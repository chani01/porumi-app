package com.chani.porumi.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.chani.porumi.data.AccountInfo
import com.chani.porumi.data.NICKNAME_MAX_LENGTH
import com.chani.porumi.data.normalizeNickname
import com.chani.porumi.data.AnalysisRepository
import com.chani.porumi.data.AuthRepository
import com.chani.porumi.data.NotificationPrefs
import com.chani.porumi.data.NotificationSettingsRepository
import com.chani.porumi.data.PetRepository
import com.chani.porumi.domain.Pet
import com.chani.porumi.ui.components.latestPhotoByPet
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class MyViewModel(
    authRepository: AuthRepository,
    petRepository: PetRepository,
    analysisRepository: AnalysisRepository,
) : ViewModel() {
    val account: StateFlow<AccountInfo> = authRepository.account
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), authRepository.currentAccount)
    val pets: StateFlow<List<Pet>> = petRepository.pets

    /** 아이별 가장 최근 사진 (함께하는 친구들 카드의 프로필) */
    val avatars: StateFlow<Map<String, String>> = analysisRepository.analyses
        .map(::latestPhotoByPet)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyMap())
}

data class AccountUiState(
    val loading: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

class AccountViewModel(private val authRepository: AuthRepository) : ViewModel() {

    val account: StateFlow<AccountInfo> = authRepository.account
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), authRepository.currentAccount)

    private val _state = MutableStateFlow(AccountUiState())
    val state: StateFlow<AccountUiState> = _state.asStateFlow()

    fun changePassword(newPassword: String) {
        if (newPassword.length < 6) {
            _state.update { it.copy(error = "비밀번호는 6자 이상이어야 해요.") }
            return
        }
        run(success = "비밀번호를 변경했어요.", failure = "비밀번호를 변경하지 못했어요.") {
            authRepository.changePassword(newPassword)
        }
    }

    /** 빈 값이면 닉네임을 지워 SNS 이름으로 돌아간다 */
    fun changeNickname(input: String) {
        val nickname = normalizeNickname(input)
        if ((nickname?.length ?: 0) > NICKNAME_MAX_LENGTH) {
            _state.update { it.copy(error = "닉네임은 ${NICKNAME_MAX_LENGTH}자 이내로 입력해 주세요.") }
            return
        }
        val success = if (nickname == null) "닉네임을 지웠어요." else "닉네임을 변경했어요."
        run(success = success, failure = "닉네임을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.") {
            authRepository.updateNickname(nickname)
        }
    }

    /** 로그아웃 → 루트(MainViewModel)가 로그인 화면으로 전환 */
    fun signOut() = run(success = null, failure = "로그아웃하지 못했어요.") { authRepository.signOut() }

    /** 회원 탈퇴 → 서버에서 사진·기록·계정 삭제 후 로그인 화면으로 전환 */
    fun deleteAccount() = run(success = null, failure = "탈퇴 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.") {
        authRepository.deleteAccount()
    }

    fun clearMessage() = _state.update { it.copy(message = null, error = null) }

    private fun run(success: String?, failure: String, block: suspend () -> Unit) {
        if (_state.value.loading) return
        _state.update { it.copy(loading = true, message = null, error = null) }
        viewModelScope.launch {
            try {
                block()
                _state.update { it.copy(loading = false, message = success) }
            } catch (e: Exception) {
                _state.update { it.copy(loading = false, error = failure) }
            }
        }
    }
}

class NotificationSettingsViewModel(private val repository: NotificationSettingsRepository) : ViewModel() {
    val prefs: StateFlow<NotificationPrefs> = repository.prefs
    fun update(transform: (NotificationPrefs) -> NotificationPrefs) = repository.update(transform)
}
