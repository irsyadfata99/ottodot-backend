import { Router } from "express";
import {
  postBooking,
  payBooking,
  getBookingStatus,
} from "../controllers/bookings.controller";

const router = Router();

router.post("/", postBooking);
router.post("/:id/pay", payBooking);
router.get("/:id", getBookingStatus);

export default router;
