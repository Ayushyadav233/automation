import mongoose from 'mongoose'

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/myimagegen'

declare global {
  // eslint-disable-next-line no-var
  var mongooseCache: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null } | undefined
}

globalThis.mongooseCache = globalThis.mongooseCache || { conn: null, promise: null }

export async function connectDB() {
  if (globalThis.mongooseCache!.conn) return globalThis.mongooseCache!.conn

  if (!globalThis.mongooseCache!.promise) {
    globalThis.mongooseCache!.promise = mongoose.connect(MONGODB_URI)
  }

  globalThis.mongooseCache!.conn = await globalThis.mongooseCache!.promise
  return globalThis.mongooseCache!.conn
}
