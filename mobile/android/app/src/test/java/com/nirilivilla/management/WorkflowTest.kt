package com.nirilivilla.management
import org.junit.Assert.*
import org.junit.Test
class WorkflowTest {
    @Test fun kitchenSequence(){
        assertEquals("Preparing", nextStage("Sent"))
        assertEquals("Ready", nextStage("Preparing"))
        assertEquals("Served", nextStage("Ready"))
    }
    @Test fun closedAndPendingAreNotAdvanced(){
        listOf("Served","Cancelled","Awaiting cashier","").forEach{assertNull(nextStage(it))}
    }
}