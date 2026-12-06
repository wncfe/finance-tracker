package ru.ponedelyam.companion

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.URI
import java.net.URL
import javax.net.ssl.HttpsURLConnection

class ApiError(val status: Int, message: String) : Exception(message)
class Api(private val store: Store) {
    companion object {
        fun origin(value: String): String {
            val uri = URI(value.trim())
            require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null && uri.query == null && uri.fragment == null && (uri.path.isNullOrEmpty() || uri.path == "/")) { "Укажите HTTPS-адрес сервера без пути, например https://example.workers.dev" }
            return uri.toString().trimEnd('/')
        }
    }

    private fun summaryShape(value: JSONObject): SummaryShape {
        val remaining = value.opt("remaining")
        val daysLeft = value.opt("daysLeft")
        return SummaryShape(
            today = value.opt("today") as? String,
            hasRemaining = value.has("remaining"),
            remainingIsNumberOrNull = remaining is Number || remaining == JSONObject.NULL,
            todaySpentIsNumber = value.opt("todaySpent") is Number,
            hasDaysLeft = value.has("daysLeft"),
            daysLeftIsNumberOrNull = daysLeft is Number || daysLeft == JSONObject.NULL,
            hasTopCategories = value.optJSONArray("topCategories") != null,
            progressIsNumber = value.opt("progress") is Number,
        )
    }

    private fun requireSummary(value: JSONObject): JSONObject {
        if (!isValidSummaryShape(summaryShape(value))) throw ApiProtocolFailure()
        return value
    }

    suspend fun request(path: String, body: JSONObject? = null, server: String? = null): JSONObject = withContext(Dispatchers.IO) {
        val state = store.read()
        val base = try {
            origin(server ?: state.optString("server"))
        } catch (_: Exception) {
            throw ServerAddressFailure()
        }
        val conn = try {
            URL("$base/api/companion/$path").openConnection() as HttpsURLConnection
        } catch (_: Exception) {
            throw ServerAddressFailure()
        }
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            conn.requestMethod = if (body == null) "GET" else "POST"
            if (server == null) conn.setRequestProperty("Authorization", "Bearer ${state.optString("token")}")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val parsed = try {
                JSONObject(text)
            } catch (_: JSONException) {
                null
            }
            if (status in 200..299 && parsed == null) throw ApiProtocolFailure()
            val result = parsed ?: JSONObject()
            if (status !in 200..299) {
                throw ApiError(
                    status,
                    if (status == 401) "Доступ истёк или отозван. Подключите устройство заново."
                    else result.optString("error", "Сервер недоступен (" + status + "). Повторите позже."),
                )
            }
            result
        } catch (e: ApiError) {
            throw e
        } catch (e: CompanionClientFailure) {
            throw e
        } catch (e: IOException) {
            throw ApiTransportFailure(companionFailureKind(e))
        } finally {
            conn.disconnect()
        }
    }

    suspend fun sync() {
        try {
            val result = requireSummary(request("summary"))
            store.update { it.put("summary", result); it.remove("syncError") }
        } catch (e: Exception) {
            store.update { it.put("syncError", widgetSyncErrorLabel(e)) }
            throw e
        }
    }

    suspend fun submit(): JSONObject {
        store.update { it.put("frozen", true) }
        val state = store.read()
        val operationId = state.optString("operationId")
        val text = state.optString("draft")
        if (operationId.isBlank() || text.isBlank()) throw LocalStoreFailure()

        val result = request(
            "submit",
            JSONObject().put("operationId", operationId).put("text", text),
        )
        val summary = result.optJSONObject("summary")
        val shape = SubmissionShape(
            idMatchesRequest = result.opt("id") is String && result.optString("id") == operationId,
            textMatchesRequest = result.opt("text") is String && result.optString("text") == text,
            itemsAreArray = result.optJSONArray("items") != null,
            status = result.optString("status"),
            summaryIsValid = summary != null && isValidSummaryShape(summaryShape(summary)),
        )
        if (!isValidSubmissionShape(shape)) throw ApiProtocolFailure()
        if (shape.status == "confirmed") requireSummary(summary!!)
        return result
    }
}
