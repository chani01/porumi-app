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
        assertEquals("a@test.com", info.title)
        assertNull(info.social)
        assertTrue(info.hasPassword)
    }

    @Test
    fun SNS_로그인은_비밀번호가_없다() {
        val info = accountInfoOf("a@gmail.com", app("google"), null)
        assertEquals(SocialLogin.GOOGLE, info.social)
        assertFalse(info.hasPassword)
        assertEquals("a@gmail.com", info.title)
    }

    @Test
    fun 이메일_없는_SNS_계정은_이름을_제목으로() {
        val meta = buildJsonObject {
            put("name", JsonPrimitive("  "))
            put("full_name", JsonNull)
            put("nickname", JsonPrimitive("길동"))
        }
        val info = accountInfoOf("", app("custom:naver"), meta)
        assertNull(info.email)
        assertEquals("길동", info.name)
        assertEquals("길동", info.title)
    }

    @Test
    fun 이메일도_이름도_없으면_제공자_계정() {
        assertEquals("카카오 계정", accountInfoOf(null, app("kakao"), buildJsonObject { }).title)
        assertEquals("내 계정", AccountInfo.Empty.title)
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
