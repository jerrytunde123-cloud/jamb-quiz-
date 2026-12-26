/**
 * Anonymous learner identity for monetization.
 *
 * There is no sign-in: each browser gets an httpOnly `jamb_uid` cookie. API
 * routes resolve (or create) that id and echo it back on the response, so
 * wallets, passes, free-trial usage and Paystack payments stay attached to the
 * same learner even when they return from an external checkout.
 */
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

const USER_COOKIE = "jamb_uid";
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function isValidUserId(value: string | undefined | null): value is string {
  return Boolean(value && USER_ID_PATTERN.test(value));
}

export async function resolveRequestUserId(): Promise<{
  userId: string;
  isNew: boolean;
}> {
  const store = await cookies();
  const existing = store.get(USER_COOKIE)?.value;
  if (isValidUserId(existing)) return { userId: existing, isNew: false };
  return {
    userId: `u_${randomUUID().replace(/-/g, "")}`,
    isNew: true,
  };
}

/** Attach/refresh the learner cookie on a route-handler response. */
export function withUserCookie<T extends NextResponse>(
  response: T,
  userId: string
): T {
  response.cookies.set({
    name: USER_COOKIE,
    value: userId,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
  return response;
}
