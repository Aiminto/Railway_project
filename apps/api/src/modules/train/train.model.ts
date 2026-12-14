// train.model.ts

import { ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export interface Train {
  _id?: ObjectId;

  trainNumber: string;
  name: string;

  totalSeats: number;

  operatorId: ObjectId;

  active: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export const trainCollection = db.collection<Train>('trains')