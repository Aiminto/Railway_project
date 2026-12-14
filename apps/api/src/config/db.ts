import { MongoClient } from 'mongodb';

import 'dotenv/config'

const client = new MongoClient(`mongodb://${process.env.DB_USER}:${process.env.DB_PASSWORD}@ac-1obd5kv-shard-00-00.3liq5el.mongodb.net:27017,ac-1obd5kv-shard-00-01.3liq5el.mongodb.net:27017,ac-1obd5kv-shard-00-02.3liq5el.mongodb.net:27017/?ssl=true&replicaSet=atlas-i597mo-shard-0&authSource=admin`);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

export const db = client.db('trainTicket')
// Call this only when your application terminates
export async function disconnectFromMongoDB() {
  await client.close();
}