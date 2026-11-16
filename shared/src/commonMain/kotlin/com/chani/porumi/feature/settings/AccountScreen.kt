package com.chani.porumi.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.PersonRemove
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import org.koin.compose.viewmodel.koinViewModel
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import com.chani.porumi.ui.components.ActivityIndicator
import com.chani.porumi.ui.components.AlertAction
import com.chani.porumi.ui.components.AlertActionStyle
import com.chani.porumi.ui.components.CheckCircle
import com.chani.porumi.ui.components.PorumiAlertDialog
import com.chani.porumi.ui.components.PorumiTextField
import com.chani.porumi.ui.components.SocialBadge
import com.chani.porumi.data.AccountInfo
import com.chani.porumi.data.NICKNAME_MAX_LENGTH
import com.chani.porumi.ui.theme.Tints

private enum class AccountDialog { Nickname, Password, SignOut, Delete }

/** 마이 > 내 계정 설정: 닉네임, 로그인 방식(SNS), 이메일, 비밀번호 변경(이메일 계정만), 로그아웃, 회원 탈퇴 */
@Composable
fun AccountScreen(onBack: () -> Unit, viewModel: AccountViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var dialog by remember { mutableStateOf<AccountDialog?>(null) }

    SettingsPage(title = "내 계정 설정", onBack = onBack) {
        val account by viewModel.account.collectAsStateWithLifecycle()
        val socials = account.socials
        SettingsSection(
            "계정 정보",
            footer = if (socials.isNotEmpty() && !account.hasPassword) {
                "${socials.joinToString("·") { it.providerName }} 계정으로 로그인해서 따로 비밀번호가 없어요."
            } else {
                null
            },
        ) {
            SettingsRow(
                "닉네임",
                Icons.Outlined.Badge,
                { dialog = AccountDialog.Nickname },
                subtitle = account.displayName ?: "설정해 주세요",
                iconColor = Tints.Orange,
            )
            if (socials.isNotEmpty()) {
                // 이메일이 같으면 여러 방식이 한 계정에 연결된다 → 연결된 방식을 모두 표시
                val methods = (if (account.hasPassword) listOf("이메일") else emptyList()) + socials.map { it.providerName }
                SettingsRow(
                    "로그인 방식",
                    icon = null,
                    onClick = null,
                    subtitle = methods.joinToString(" · "),
                    leading = { SocialBadge(socials.first(), size = SettingsLeadingSize) },
                    trailing = if (socials.size > 1) {
                        { Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { socials.drop(1).forEach { SocialBadge(it, size = 22.dp) } } }
                    } else {
                        null
                    },
                )
            }
            // SNS 계정은 이메일을 주지 않을 수 있다 (카카오 이메일 미동의 등) → 이메일 행 생략
            account.email?.let { email ->
                SettingsRow("이메일", Icons.Outlined.Email, onClick = null, subtitle = email, iconColor = Tints.Blue)
            }
            if (account.hasPassword) {
                SettingsRow("비밀번호 변경", Icons.Outlined.Lock, { dialog = AccountDialog.Password }, iconColor = Tints.Gray)
            }
        }
        SettingsSection(null) {
            SettingsRow("로그아웃", Icons.AutoMirrored.Outlined.Logout, { dialog = AccountDialog.SignOut }, iconColor = Tints.Orange)
        }
        SettingsSection(null) {
            SettingsRow(
                "회원 탈퇴",
                Icons.Outlined.PersonRemove,
                { dialog = AccountDialog.Delete },
                titleColor = MaterialTheme.colorScheme.error,
                iconColor = Tints.Red,
            )
        }

        Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.loading) ActivityIndicator(Modifier.align(Alignment.CenterHorizontally))
            state.message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }

    when (dialog) {
        AccountDialog.Nickname -> NicknameDialog(
            current = viewModel.account.value,
            onDismiss = { dialog = null },
            onConfirm = {
                viewModel.changeNickname(it)
                dialog = null
            },
        )
        AccountDialog.Password -> PasswordDialog(
            onDismiss = { dialog = null },
            onConfirm = {
                viewModel.changePassword(it)
                dialog = null
            },
        )
        AccountDialog.SignOut -> PorumiAlertDialog(
            onDismissRequest = { dialog = null },
            title = "로그아웃할까요?",
            actions = listOf(
                AlertAction("취소", AlertActionStyle.Cancel) { dialog = null },
                AlertAction("로그아웃", AlertActionStyle.Destructive) {
                    dialog = null
                    viewModel.signOut()
                },
            ),
        )
        AccountDialog.Delete -> DeleteAccountDialog(
            onDismiss = { dialog = null },
            onConfirm = {
                dialog = null
                viewModel.deleteAccount()
            },
        )
        null -> Unit
    }
}

@Composable
private fun NicknameDialog(current: AccountInfo, onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var nickname by remember { mutableStateOf(current.nickname ?: current.name.orEmpty()) }
    val tooLong = nickname.trim().length > NICKNAME_MAX_LENGTH
    // 비워 두면 SNS 이름으로 돌아간다는 안내 (SNS 이름이 없으면 아이 이름으로)
    val fallback = current.name?.let { "비워 두면 \"$it\"(으)로 보여요." } ?: "비워 두면 아이 이름으로 보여요."
    PorumiAlertDialog(
        onDismissRequest = onDismiss,
        title = "닉네임",
        message = "마이 탭에 보이는 이름이에요. ${NICKNAME_MAX_LENGTH}자 이내로 입력해 주세요.\n$fallback",
        actions = listOf(
            AlertAction("취소", AlertActionStyle.Cancel, onClick = onDismiss),
            AlertAction("저장", enabled = !tooLong) { onConfirm(nickname) },
        ),
    ) {
        PorumiTextField(
            value = nickname,
            onValueChange = { nickname = it },
            placeholder = "닉네임",
            errorText = if (tooLong) "${NICKNAME_MAX_LENGTH}자 이내로 입력해 주세요" else null,
        )
    }
}

@Composable
private fun PasswordDialog(onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    val mismatch = confirm.isNotEmpty() && password != confirm
    PorumiAlertDialog(
        onDismissRequest = onDismiss,
        title = "비밀번호 변경",
        message = "새 비밀번호를 6자 이상 입력해 주세요.",
        actions = listOf(
            AlertAction("취소", AlertActionStyle.Cancel, onClick = onDismiss),
            AlertAction("변경", enabled = password.length >= 6 && password == confirm) { onConfirm(password) },
        ),
    ) {
        PorumiTextField(
            value = password,
            onValueChange = { password = it },
            placeholder = "새 비밀번호",
            secure = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        )
        PorumiTextField(
            value = confirm,
            onValueChange = { confirm = it },
            placeholder = "새 비밀번호 확인",
            errorText = if (mismatch) "비밀번호가 일치하지 않아요" else null,
            secure = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        )
    }
}

@Composable
private fun DeleteAccountDialog(onDismiss: () -> Unit, onConfirm: () -> Unit) {
    var agreed by remember { mutableStateOf(false) }
    PorumiAlertDialog(
        onDismissRequest = onDismiss,
        title = "정말 탈퇴할까요?",
        message = "탈퇴하면 아래 정보가 모두 삭제되고 되돌릴 수 없어요.",
        actions = listOf(
            AlertAction("취소", AlertActionStyle.Cancel, onClick = onDismiss),
            AlertAction("탈퇴하기", AlertActionStyle.Destructive, enabled = agreed, onClick = onConfirm),
        ),
    ) {
        Text(
            "• 등록한 반려동물 정보\n• 업로드한 모든 사진과 표정 분석 기록\n• 계정 정보",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(12.dp),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            CheckCircle(checked = agreed, onCheckedChange = { agreed = it })
            Text("위 내용을 확인했어요", style = MaterialTheme.typography.bodyMedium)
        }
    }
}
