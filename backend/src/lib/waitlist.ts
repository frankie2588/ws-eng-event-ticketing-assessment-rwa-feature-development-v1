import { generateTicketCode, generateQRData } from "./qr.js";

/**
 * Promotes the next waitlisted user for an event to CONFIRMED status.
 * Called inside the cancellation transaction so promotion is atomic with cancel.
 *
 * Promotion order: earliest createdAt (FIFO).
 * For tiered events: only promotes if the cancelled tier has capacity,
 * but since we're inside a cancel transaction the tier count was already
 * decremented — so we just need to find the next waitlisted entry.
 *
 * Note: waitlisted bookings don't have a seatTier assigned (they joined
 * when the event was sold out). The promoted booking inherits the event's
 * base price. This matches the seed data pattern.
 */
export async function promoteNextWaitlisted(
  tx: any,
  eventId: string,
  cancelledSeatTierId: string | null,
): Promise<void> {
  // Find the earliest waitlisted booking for this event
  const next = await tx.booking.findFirst({
    where: {
      eventId,
      status: "WAITLISTED",
    },
    orderBy: { createdAt: "asc" },
    include: { event: true },
  });

  if (!next) return;

  // Generate fresh ticket credentials for the promoted user
  const ticketCode = generateTicketCode();
  const qrCodeData = generateQRData(ticketCode);

  // Promote: update status, assign ticket credentials, set price
  await tx.booking.update({
    where: { id: next.id },
    data: {
      status: "CONFIRMED",
      ticketCode,
      qrCodeData,
      pricePaid: next.event.price,
      waitlistPosition: null,
    },
  });

  // Increment event capacity for the newly confirmed booking
  await tx.event.update({
    where: { id: eventId },
    data: { soldCount: { increment: 1 } },
  });
}
