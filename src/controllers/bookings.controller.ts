import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  createBooking,
  confirmBookingPayment,
  getBooking,
  BookingError,
} from "../services/booking.service";

const createBookingSchema = z.object({
  studentId: z.number().int().positive(),
  trialClassId: z.number().int().positive(),
});

const payBookingSchema = z.object({
  forceFail: z.boolean().optional(),
});

export async function postBooking(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { studentId, trialClassId } = createBookingSchema.parse(req.body);
    const booking = await createBooking(studentId, trialClassId);
    res.status(201).json(booking);
  } catch (err) {
    next(err);
  }
}

export async function payBooking(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const bookingId = Number(req.params.id);
    const { forceFail } = payBookingSchema.parse(req.body ?? {});
    const booking = await confirmBookingPayment(bookingId, { forceFail });
    res.json(booking);
  } catch (err) {
    // A failed payment is still a *successful* API call describing the
    // outcome - only throw a real HTTP error for actual failures
    // (not found, already processed, class full, duplicate).
    if (err instanceof BookingError && err.code === "CLASS_FULL") {
      // booking row was already updated to payment_failed; report it.
      const bookingId = Number(req.params.id);
      const booking = await getBooking(bookingId);
      res.status(200).json({ ...booking, reason: err.message });
      return;
    }
    next(err);
  }
}

export async function getBookingStatus(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const bookingId = Number(req.params.id);
    const booking = await getBooking(bookingId);
    res.json(booking);
  } catch (err) {
    next(err);
  }
}
