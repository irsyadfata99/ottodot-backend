export type BookingStatus =
  | "pending_payment"
  | "confirmed"
  | "payment_failed"
  | "cancelled";

export type PaymentStatus = "success" | "failed";

export interface Parent {
  id: number;
  name: string;
  email: string;
}

export interface Student {
  id: number;
  parent_id: number;
  name: string;
}

export interface TrialClass {
  id: number;
  subject: string;
  starts_at: string;
  capacity: number;
}

export interface Booking {
  id: number;
  student_id: number;
  trial_class_id: number;
  status: BookingStatus;
  created_at: string;
}

export interface PaymentAttempt {
  id: number;
  booking_id: number;
  status: PaymentStatus;
  created_at: string;
}

export interface TrialClassWithAvailability extends TrialClass {
  confirmed_count: number;
  available_seats: number;
}

export interface RosterEntry {
  booking_id: number;
  student_id: number;
  student_name: string;
  parent_name: string;
  parent_email: string;
}
