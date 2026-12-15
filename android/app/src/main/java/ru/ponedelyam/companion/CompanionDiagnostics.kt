package ru.ponedelyam.companion

import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

internal enum class CompanionFailureKind {
    DNS, TLS, TIMEOUT, CONNECTION, ADDRESS, STORAGE, RESPONSE, UNKNOWN
}

internal open class CompanionClientFailure(val kind: CompanionFailureKind) : Exception()
internal class LocalStoreFailure : CompanionClientFailure(CompanionFailureKind.STORAGE)
internal class ApiProtocolFailure : CompanionClientFailure(CompanionFailureKind.RESPONSE)
internal class ServerAddressFailure : CompanionClientFailure(CompanionFailureKind.ADDRESS)
internal class ApiTransportFailure(kind: CompanionFailureKind) : CompanionClientFailure(kind)

internal sealed class StoreReadState<out T> {
    data class Ready<T>(val value: T) : StoreReadState<T>()
    data class Failed(val error: Throwable) : StoreReadState<Nothing>()
}

internal fun <T> readStoreState(read: () -> T): StoreReadState<T> =
    try {
        StoreReadState.Ready(read())
    } catch (error: Exception) {
        StoreReadState.Failed(error)
    }

internal data class SummaryShape(
    val today: String?,
    val hasRemaining: Boolean,
    val remainingIsNumberOrNull: Boolean,
    val todaySpentIsNumber: Boolean,
    val hasDaysLeft: Boolean,
    val daysLeftIsNumberOrNull: Boolean,
    val hasTopCategories: Boolean,
    val progressIsNumber: Boolean,
)

internal fun isValidSummaryShape(shape: SummaryShape): Boolean =
    shape.today?.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")) == true &&
        shape.hasRemaining &&
        shape.remainingIsNumberOrNull &&
        shape.todaySpentIsNumber &&
        shape.hasDaysLeft &&
        shape.daysLeftIsNumberOrNull &&
        shape.hasTopCategories &&
        shape.progressIsNumber

internal data class SubmissionShape(
    val idMatchesRequest: Boolean,
    val textMatchesRequest: Boolean,
    val itemsAreArray: Boolean,
    val status: String,
    val summaryIsValid: Boolean,
)

internal fun isValidSubmissionShape(shape: SubmissionShape): Boolean =
    shape.idMatchesRequest &&
        shape.textMatchesRequest &&
        shape.itemsAreArray &&
        when (shape.status) {
            "confirmed" -> shape.summaryIsValid
            // 0.1.x pending receipts remain valid for the documented compatibility flow.
            "pending" -> true
            else -> false
        }

internal fun companionFailureKind(error: Throwable): CompanionFailureKind {
    val chain = mutableListOf<Throwable>()
    val seen = HashSet<Throwable>()
    var current: Throwable? = error
    while (current != null && seen.add(current)) {
        chain += current
        current = current.cause
    }

    chain.filterIsInstance<CompanionClientFailure>().firstOrNull()?.let { return it.kind }
    if (chain.any { it is UnknownHostException }) return CompanionFailureKind.DNS
    if (chain.any { it is SSLException }) return CompanionFailureKind.TLS
    if (chain.any { it is SocketTimeoutException }) return CompanionFailureKind.TIMEOUT
    if (chain.any { it is ConnectException || it is IOException }) return CompanionFailureKind.CONNECTION
    return CompanionFailureKind.UNKNOWN
}

internal fun companionErrorMessage(error: Throwable, expenseSubmission: Boolean = false): String {
    if (error is ApiError) {
        val detail = error.message?.takeIf { it.isNotBlank() }
            ?: "Сервер отклонил запрос."
        val http = if (error.status in 500..599 || error.status == 401) "HTTP " + error.status + ": " else ""
        val retry = expenseSubmission && (error.status in 500..599 || error.status == 401)
        val retryInfo = if (retry) {
            " Текст и прежний ID запроса сохранены; повторите с тем же запросом после устранения ошибки."
        } else ""
        return http + detail + retryInfo
    }

    val kind = companionFailureKind(error)
    val message = when (kind) {
        CompanionFailureKind.DNS -> "Не удалось найти сервер (DNS)."
        CompanionFailureKind.TLS -> "Не удалось установить защищённое соединение (TLS)."
        CompanionFailureKind.TIMEOUT -> "Истекло время ожидания ответа сервера."
        CompanionFailureKind.CONNECTION -> "Соединение оборвалось до ответа сервера."
        CompanionFailureKind.ADDRESS -> "Не удалось открыть настроенный HTTPS-адрес сервера."
        CompanionFailureKind.STORAGE -> "Сбой защищённого хранилища телефона. Не очищайте данные приложения."
        CompanionFailureKind.RESPONSE -> "Сервер вернул ответ неподходящего формата."
        CompanionFailureKind.UNKNOWN -> "Не удалось определить причину ошибки."
    }
    val safeToRetryWithSameId = expenseSubmission &&
        kind in setOf(
            CompanionFailureKind.DNS,
            CompanionFailureKind.TLS,
            CompanionFailureKind.TIMEOUT,
            CompanionFailureKind.CONNECTION,
            CompanionFailureKind.ADDRESS,
            CompanionFailureKind.RESPONSE,
        )
    return if (safeToRetryWithSameId) {
        message + " Черновик и прежний ID запроса сохранены для безопасного повтора."
    } else message
}

internal fun widgetSyncErrorLabel(error: Throwable): String {
    if (error is ApiError) {
        return when {
            error.status == 401 -> "Подключите заново"
            error.status in 500..599 -> "HTTP " + error.status
            else -> "HTTP " + error.status
        }
    }
    return when (companionFailureKind(error)) {
        CompanionFailureKind.DNS -> "Ошибка DNS"
        CompanionFailureKind.TLS -> "Ошибка TLS"
        CompanionFailureKind.TIMEOUT -> "Таймаут"
        CompanionFailureKind.CONNECTION -> "Нет связи"
        CompanionFailureKind.ADDRESS -> "Адрес сервера"
        CompanionFailureKind.STORAGE -> "Ошибка данных"
        CompanionFailureKind.RESPONSE -> "Ошибка ответа"
        CompanionFailureKind.UNKNOWN -> "Ошибка запроса"
    }
}
