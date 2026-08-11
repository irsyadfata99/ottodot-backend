import express, { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { BookingError } from "./services/booking.service";
import classesRoutes from "./routes/classes.routes";
import rosterRoutes from "./routes/roster.routes";
import bookingsRoutes from "./routes/bookings.routes";
import cors from "cors";

const app = express();

app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/classes", classesRoutes);
app.use("/classes", rosterRoutes); // adds GET /classes/:id/roster
app.use("/bookings", bookingsRoutes);

// centralized error handler
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof ZodError) {
    res.status(400).json({ error: "ValidationError", details: err.issues });
    return;
  }

  if (err instanceof BookingError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  console.error(err);
  res.status(500).json({ error: "InternalServerError" });
});

export default app;
