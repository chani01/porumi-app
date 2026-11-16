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
    val name: String?,
    /** 이 계정에 연결된 SNS 로그인 (연결된 순서). 비어 있으면 이메일 로그인만 있는 계정 */
    val socials: List<SocialLogin>,
    /** 이메일·비밀번호 로그인이 연결돼 있는지 (비밀번호 변경 노출 여부) */
    val hasPassword: Boolean,
) {
    /** 대표 SNS (배지 하나만 보여 줄 곳에서 사용) */
    val social: SocialLogin? get() = socials.firstOrNull()

    /** 계정을 가리키는 한 줄: 이메일 → 이름 → "네이버 계정" → "내 계정" */
    val title: String
        get() = email ?: name ?: social?.let { "${it.providerName} 계정" } ?: "내 계정"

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

private fun JsonObject?.string(key: String): String? = (this?.get(key) as? JsonPrimitive)
    ?.takeIf { it.isString }
    ?.content
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
