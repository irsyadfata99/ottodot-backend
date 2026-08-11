import { Request, Response, NextFunction } from "express";
import { listClassesWithAvailability } from "../services/booking.service";

export async function listClasses(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const classes = await listClassesWithAvailability();
    res.json(classes);
  } catch (err) {
    next(err);
  }
}
