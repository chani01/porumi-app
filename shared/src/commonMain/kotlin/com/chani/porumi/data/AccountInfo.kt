package com.chani.porumi.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * 설정 화면에 보여 줄 로그인 계정 정보.
 * SNS 계정은 이메일이 없을 수 있다 (카카오 이메일 미동의, 네이버 이메일 미제공 등).
 * 이메일이 같으면 Supabase 가 여러 로그인 방식을 한 계정에 자동 연결한다 (예: 이메일 가입 + 네이버).
 */
data class AccountInfo(
    val email: String?,
    /** SNS 가 준 이름 (카카오 닉네임, 네이버 이름, 구글 이름 등) */
    val name: String?,
    /** 사용자가 앱에서 직접 정한 닉네임 (user_metadata.display_name) */
    val nickname: String? = null,
    /** 이 계정에 연결된 SNS 로그인 (연결된 순서). 비어 있으면 이메일 로그인만 있는 계정 */
    val socials: List<SocialLogin>,
    /** 이메일·비밀번호 로그인이 연결돼 있는지 (비밀번호 변경 노출 여부) */
    val hasPassword: Boolean,
) {
    /** 대표 SNS (배지 하나만 보여 줄 곳에서 사용) */
    val social: SocialLogin? get() = socials.firstOrNull()

    /** 화면에 보여 줄 이름: 직접 정한 닉네임 → SNS 이름. 이메일은 개인정보라 쓰지 않는다 */
    val displayName: String? get() = nickname ?: name

    /** 마이 탭 계정 카드 제목: 닉네임 → SNS 이름 → "모모 보호자" → "내 계정" */
    fun cardTitle(firstPetName: String?): String = displayName ?: firstPetName?.let { "$it 보호자" } ?: "내 계정"

    companion object {
        val Empty = AccountInfo(email = null, name = null, socials = emptyList(), hasPassword = false)
    }
}

/**
 * Supabase 사용자 정보 → [AccountInfo].
 * - 로그인 방식: app_metadata.providers (연결된 전부, 예: ["email", "custom:naver"]).
 *   app_metadata.provider 는 처음 가입한 방식 하나뿐이라 연결된 SNS 를 놓친다 — providers 가 없을 때만 사용.
 * - 이름: user_metadata 의 name → full_name → nickname → preferred_username (제공자마다 키가 다름)
 */
internal fun accountInfoOf(email: String?, appMetadata: JsonObject?, userMetadata: JsonObject?): AccountInfo = AccountInfo(
    email = email?.trim()?.takeIf { it.isNotEmpty() },
    name = NAME_KEYS.firstNotNullOfOrNull { userMetadata.string(it) },
    nickname = userMetadata.string(DISPLAY_NAME_KEY),
    socials = providersOf(appMetadata).mapNotNull(::socialLoginOf).distinct(),
    hasPassword = "email" in providersOf(appMetadata),
)

private fun providersOf(appMetadata: JsonObject?): List<String> {
    val list = (appMetadata?.get("providers") as? JsonArray)
        ?.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content?.trim()?.lowercase() }
        .orEmpty()
    return list.ifEmpty { listOfNotNull(appMetadata.string("provider")?.lowercase()) }
}

/** app_metadata.provider 값 → SNS 제공자. 이메일 로그인이나 알 수 없는 값이면 null */
internal fun socialLoginOf(provider: String?): SocialLogin? = when (provider?.trim()?.lowercase()?.removePrefix("custom:")) {
    "kakao" -> SocialLogin.KAKAO
    "naver" -> SocialLogin.NAVER
    "apple" -> SocialLogin.APPLE
    "google" -> SocialLogin.GOOGLE
    else -> null
}

private val NAME_KEYS = listOf("name", "full_name", "nickname", "preferred_username")

/**
 * 앱 닉네임을 저장하는 user_metadata 키. SNS 가 채우는 키(name, nickname 등)와 겹치지 않아
 * 다시 로그인해도 덮어써지지 않는다.
 */
internal const val DISPLAY_NAME_KEY = "display_name"

const val NICKNAME_MAX_LENGTH = 20

/** 닉네임 입력 정리: 앞뒤 공백 제거·연속 공백 하나로. 비어 있으면 null (닉네임 해제 → SNS 이름으로) */
fun normalizeNickname(input: String): String? = input.trim().replace(Regex("\\s+"), " ").takeIf { it.isNotEmpty() }

private fun JsonObject?.string(key: String): String? = (this?.get(key) as? JsonPrimitive)
    ?.takeIf { it.isString }
    ?.content
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
