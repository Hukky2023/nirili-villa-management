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
    @Test fun pickupTransitions(){
        assertEquals("on-the-way",nextPickup("Assigned"))
        assertEquals("arrived",nextPickup("Driver on the way"))
        assertEquals("arrived",nextPickup("Pending pickup"))
        assertEquals("boarded",nextPickup("Arrived"))
        assertEquals("complete",nextPickup("On trip"))
        listOf("Cancelled","Completed","Scheduled","Boarded","").forEach{assertNull(nextPickup(it))}
    }
}