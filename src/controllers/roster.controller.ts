import { Request, Response, NextFunction } from "express";
import { getClassRoster } from "../services/booking.service";

export async function getRoster(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const trialClassId = Number(req.params.id);
    const roster = await getClassRoster(trialClassId);
    res.json({
      trial_class_id: trialClassId,
      confirmed_count: roster.length,
      students: roster,
    });
  } catch (err) {
    next(err);
  }
}
