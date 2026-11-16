package com.chani.porumi.data

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AccountInfoTest {

    private fun app(provider: String) = buildJsonObject { put("provider", JsonPrimitive(provider)) }

    private fun app(provider: String, vararg providers: String) = buildJsonObject {
        put("provider", JsonPrimitive(provider))
        put("providers", JsonArray(providers.map { JsonPrimitive(it) }))
    }

    @Test
    fun 로그인_방식_매핑() {
        assertEquals(SocialLogin.GOOGLE, socialLoginOf("google"))
        assertEquals(SocialLogin.KAKAO, socialLoginOf("kakao"))
        assertEquals(SocialLogin.APPLE, socialLoginOf("apple"))
        assertEquals(SocialLogin.NAVER, socialLoginOf("custom:naver"))
        assertEquals(SocialLogin.NAVER, socialLoginOf("Custom:Naver"))
        assertNull(socialLoginOf("email"))
        assertNull(socialLoginOf(null))
        assertNull(socialLoginOf("unknown"))
    }

    @Test
    fun 이메일_로그인은_이메일이_제목이고_비밀번호가_있다() {
        val info = accountInfoOf("a@test.com", app("email"), null)
        assertNull(info.displayName)
        assertNull(info.social)
        assertTrue(info.hasPassword)
    }

    @Test
    fun SNS_로그인은_비밀번호가_없다() {
        val info = accountInfoOf("a@gmail.com", app("google"), null)
        assertEquals(SocialLogin.GOOGLE, info.social)
        assertFalse(info.hasPassword)
    }

    @Test
    fun 이메일_없는_SNS_계정도_이름은_받는다() {
        val meta = buildJsonObject {
            put("name", JsonPrimitive("  "))
            put("full_name", JsonNull)
            put("nickname", JsonPrimitive("길동"))
        }
        val info = accountInfoOf("", app("custom:naver"), meta)
        assertNull(info.email)
        assertEquals("길동", info.name)
        assertEquals("길동", info.displayName)
    }

    @Test
    fun 카드_제목은_닉네임_SNS이름_아이보호자_순서이고_이메일은_쓰지_않는다() {
        val meta = buildJsonObject {
            put("name", JsonPrimitive("홍길동"))
            put("display_name", JsonPrimitive("노리맘"))
        }
        assertEquals("노리맘", accountInfoOf("a@test.com", app("kakao"), meta).cardTitle("모모"))
        assertEquals("길동", accountInfoOf("a@test.com", app("kakao"), buildJsonObject { put("nickname", JsonPrimitive("길동")) }).cardTitle("모모"))
        // 이메일 가입 계정은 이름이 없어 아이 이름으로
        assertEquals("모모 보호자", accountInfoOf("a@test.com", app("email"), null).cardTitle("모모"))
        assertEquals("내 계정", AccountInfo.Empty.cardTitle(null))
    }

    @Test
    fun 닉네임_입력_정리() {
        assertEquals("노리 맘", normalizeNickname("  노리   맘 "))
        assertNull(normalizeNickname("   "))
        assertNull(normalizeNickname(""))
    }

    @Test
    fun 문자열이_아닌_메타데이터_값은_무시() {
        val meta = buildJsonObject {
            put("name", JsonPrimitive(123))
            put("preferred_username", JsonPrimitive("nori_mom"))
        }
        assertEquals("nori_mom", accountInfoOf(null, app("apple"), meta).name)
    }

    @Test
    fun 이메일_가입_후_네이버가_연결된_계정은_둘_다_반영() {
        // 실제 세션 값: provider 는 처음 가입한 email, providers 에 연결된 네이버가 있다
        val info = accountInfoOf("a@naver.com", app("email", "email", "custom:naver"), null)
        assertEquals(listOf(SocialLogin.NAVER), info.socials)
        assertEquals(SocialLogin.NAVER, info.social)
        assertTrue(info.hasPassword)
    }

    @Test
    fun 구글_가입_후_네이버_연결은_연결_순서대로() {
        val info = accountInfoOf("a@gmail.com", app("google", "google", "custom:naver"), null)
        assertEquals(listOf(SocialLogin.GOOGLE, SocialLogin.NAVER), info.socials)
        assertFalse(info.hasPassword)
    }
}
