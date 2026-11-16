package com.chani.porumi.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.chani.porumi.data.SocialLogin

/** 각 사 로그인 버튼 가이드의 배경·글자·로고 색 (로그인 버튼과 설정의 로그인 방식 표시가 함께 사용) */
data class SocialBrandStyle(
    val container: Color,
    val content: Color,
    val icon: ImageVector,
    /** null 이면 로고 고유 색 (구글 4색) */
    val iconTint: Color?,
    val border: Color? = null,
)

val SocialLogin.brand: SocialBrandStyle
    get() = when (this) {
        SocialLogin.KAKAO -> SocialBrandStyle(Color(0xFFFEE500), Color(0xD9000000), BrandIcons.Kakao, Color.Black)
        SocialLogin.NAVER -> SocialBrandStyle(Color(0xFF03C75A), Color.White, BrandIcons.Naver, Color.White)
        SocialLogin.APPLE -> SocialBrandStyle(Color.Black, Color.White, BrandIcons.Apple, Color.White)
        SocialLogin.GOOGLE -> SocialBrandStyle(Color.White, Color(0xFF1F1F1F), BrandIcons.Google, null, border = Color(0xFFDADCE0))
    }

/** 로그인 방식 표시용 동그란 브랜드 배지 (브랜드 배경색 + 로고) */
@Composable
fun SocialBadge(social: SocialLogin, size: Dp, modifier: Modifier = Modifier) {
    val style = social.brand
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(style.container)
            .then(if (style.border != null) Modifier.border(1.dp, style.border, CircleShape) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        // 네이버 N 은 다른 로고보다 꽉 차 보여서 조금 작게 (로그인 버튼과 같은 비율)
        val ratio = if (social == SocialLogin.NAVER) 0.4f else 0.5f
        Icon(
            style.icon,
            contentDescription = "${social.providerName} 로그인",
            tint = style.iconTint ?: Color.Unspecified,
            modifier = Modifier.size(size * ratio),
        )
    }
}
