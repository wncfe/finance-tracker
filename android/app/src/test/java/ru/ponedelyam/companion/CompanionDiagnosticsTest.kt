package ru.ponedelyam.companion

import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CompanionDiagnosticsTest {
    @Test
    fun transportAndLocalFailuresHaveDistinctCategories() {
        val secret = "Bearer example-token private expense"
        assertEquals(CompanionFailureKind.DNS, companionFailureKind(UnknownHostException(secret)))
        assertEquals(CompanionFailureKind.TLS, companionFailureKind(SSLHandshakeException(secret)))
        assertEquals(CompanionFailureKind.TIMEOUT, companionFailureKind(SocketTimeoutException(secret)))
        assertEquals(CompanionFailureKind.CONNECTION, companionFailureKind(ConnectException(secret)))
        assertEquals(CompanionFailureKind.CONNECTION, companionFailureKind(IOException(secret)))
        assertEquals(CompanionFailureKind.STORAGE, companionFailureKind(LocalStoreFailure()))
        assertEquals(CompanionFailureKind.RESPONSE, companionFailureKind(ApiProtocolFailure()))
        assertEquals(CompanionFailureKind.ADDRESS, companionFailureKind(ServerAddressFailure()))
        assertEquals(CompanionFailureKind.UNKNOWN, companionFailureKind(IllegalStateException(secret)))
    }

    @Test
    fun nestedTransportCauseIsClassifiedWithoutEchoingExceptionText() {
        val secret = "Bearer example-token private expense"
        val wrapped = IOException("wrapper " + secret, SSLHandshakeException(secret))
        assertEquals(CompanionFailureKind.TLS, companionFailureKind(wrapped))
        assertFalse(companionErrorMessage(wrapped, expenseSubmission = true).contains(secret))
    }

    @Test
    fun validConfirmedAndLegacyPendingReceiptsRemainAccepted() {
        assertTrue(isValidSubmissionShape(SubmissionShape(true, true, true, "confirmed", true)))
        assertTrue(isValidSubmissionShape(SubmissionShape(true, true, true, "pending", false)))
        assertFalse(isValidSubmissionShape(SubmissionShape(true, true, true, "confirmed", false)))
        assertFalse(isValidSubmissionShape(SubmissionShape(false, true, true, "confirmed", true)))
        assertFalse(isValidSubmissionShape(SubmissionShape(true, false, true, "pending", false)))
        assertFalse(isValidSubmissionShape(SubmissionShape(true, true, false, "pending", false)))
        assertFalse(isValidSubmissionShape(SubmissionShape(true, true, true, "other", false)))
    }

    @Test
    fun malformedSummaryShapeIsRejectedBeforeReplacingCache() {
        val valid = SummaryShape(
            today = "2026-12-06",
            hasRemaining = true,
            remainingIsNumberOrNull = true,
            todaySpentIsNumber = true,
            hasDaysLeft = true,
            daysLeftIsNumberOrNull = true,
            hasTopCategories = true,
            progressIsNumber = true,
        )
        assertTrue(isValidSummaryShape(valid))
        assertFalse(isValidSummaryShape(valid.copy(today = null)))
        assertFalse(isValidSummaryShape(valid.copy(hasRemaining = false)))
        assertFalse(isValidSummaryShape(valid.copy(daysLeftIsNumberOrNull = false)))
        assertFalse(isValidSummaryShape(valid.copy(hasTopCategories = false)))
    }
}
