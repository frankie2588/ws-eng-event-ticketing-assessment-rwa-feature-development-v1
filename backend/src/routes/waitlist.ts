import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate } from "../middleware/auth.js";
import { generateTicketCode, generateQRData } from "../lib/qr.js";

const router = Router();

// POST /api/waitlist/:eventId/join - Join the waitlist for a sold-out event
router.post("/:eventId/join", authenticate, async (req, res) => {
  try {
    const { eventId } = req.params;
    const userId = req.user!.userId;

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: { seatTiers: true },
    });

    if (!event) {
      return res.status(404).json({
        success: false,
        error: "NOT_FOUND",
        message: "Event not found",
      });
    }

    if (event.status !== "PUBLISHED") {
      return res.status(400).json({
        success: false,
        error: "INVALID_EVENT",
        message: "Event is not available",
      });
    }

    // Check event is actually sold out
    const hasTiers = event.seatTiers.length > 0;
    const isSoldOut = hasTiers
      ? event.seatTiers.every((t) => t.soldCount >= t.capacity)
      : event.soldCount >= event.capacity;

    if (!isSoldOut) {
      return res.status(400).json({
        success: false,
        error: "NOT_SOLD_OUT",
        message: "Event still has available tickets — purchase directly",
      });
    }

    // Check user doesn't already have a confirmed booking
    const existingConfirmed = await prisma.booking.findFirst({
      where: { userId, eventId, status: "CONFIRMED" },
    });

    if (existingConfirmed) {
      return res.status(409).json({
        success: false,
        error: "ALREADY_BOOKED",
        message: "You already have a confirmed ticket for this event",
      });
    }

    // Check user isn't already on the waitlist
    const existingWaitlist = await prisma.booking.findFirst({
      where: { userId, eventId, status: "WAITLISTED" },
    });

    if (existingWaitlist) {
      return res.status(409).json({
        success: false,
        error: "ALREADY_WAITLISTED",
        message: "You are already on the waitlist for this event",
        data: { position: existingWaitlist.waitlistPosition },
      });
    }

    // Determine next position
    const waitlistCount = await prisma.booking.count({
      where: { eventId, status: "WAITLISTED" },
    });
    const position = waitlistCount + 1;

    const ticketCode = generateTicketCode();
    const qrCodeData = generateQRData(ticketCode);

    const waitlistEntry = await prisma.booking.create({
      data: {
        ticketCode,
        qrCodeData,
        status: "WAITLISTED",
        pricePaid: 0,
        discountAmount: 0,
        userId,
        eventId,
        waitlistPosition: position,
      },
      include: {
        event: {
          select: { id: true, name: true, date: true, time: true, venue: true },
        },
      },
    });

    res.status(201).json({
      success: true,
      data: {
        bookingId: waitlistEntry.id,
        position,
        eventName: waitlistEntry.event.name,
      },
      message: `You've been added to the waitlist at position ${position}`,
    });
  } catch (error) {
    console.error("Error joining waitlist:", error);
    res.status(500).json({
      success: false,
      error: "INTERNAL_ERROR",
      message: "Failed to join waitlist",
    });
  }
});

// DELETE /api/waitlist/:eventId/leave - Leave the waitlist
router.delete("/:eventId/leave", authenticate, async (req, res) => {
  try {
    const { eventId } = req.params;
    const userId = req.user!.userId;

    const entry = await prisma.booking.findFirst({
      where: { userId, eventId, status: "WAITLISTED" },
    });

    if (!entry) {
      return res.status(404).json({
        success: false,
        error: "NOT_ON_WAITLIST",
        message: "You are not on the waitlist for this event",
      });
    }

    await prisma.booking.update({
      where: { id: entry.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        waitlistPosition: null,
      },
    });

    res.json({
      success: true,
      message: "You have been removed from the waitlist",
    });
  } catch (error) {
    console.error("Error leaving waitlist:", error);
    res.status(500).json({
      success: false,
      error: "INTERNAL_ERROR",
      message: "Failed to leave waitlist",
    });
  }
});

// GET /api/waitlist/:eventId/position - Get current waitlist position
router.get("/:eventId/position", authenticate, async (req, res) => {
  try {
    const { eventId } = req.params;
    const userId = req.user!.userId;

    const entry = await prisma.booking.findFirst({
      where: { userId, eventId, status: "WAITLISTED" },
      include: {
        event: {
          select: { id: true, name: true },
        },
      },
    });

    if (!entry) {
      return res.status(404).json({
        success: false,
        error: "NOT_ON_WAITLIST",
        message: "You are not on the waitlist for this event",
      });
    }

    // Calculate live position (accounts for people who left ahead of you)
    const aheadCount = await prisma.booking.count({
      where: {
        eventId,
        status: "WAITLISTED",
        createdAt: { lt: entry.createdAt },
      },
    });
    const livePosition = aheadCount + 1;

    res.json({
      success: true,
      data: {
        bookingId: entry.id,
        position: livePosition,
        eventName: entry.event.name,
      },
    });
  } catch (error) {
    console.error("Error fetching waitlist position:", error);
    res.status(500).json({
      success: false,
      error: "INTERNAL_ERROR",
      message: "Failed to fetch waitlist position",
    });
  }
});

export default router;
