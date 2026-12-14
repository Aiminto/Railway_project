import { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export interface Payment {
  _id?: ObjectId;

  userId: ObjectId;
  orderId: ObjectId;

  amount: number;
  currency: string;

  paymentMethod: "card" | "paypal" | "bank_transfer" | "cash";

  status: "pending" | "processing" | "completed" | "failed" | "refunded";

  transactionId?: string;
  provider?: string;

  description?: string;

  metadata?: Record<string, unknown>;

  paidAt?: Date;
  refundedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export const paymentCollection = db.collection<Payment>('payments')