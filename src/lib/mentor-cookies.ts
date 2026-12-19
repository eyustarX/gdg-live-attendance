import { cookies } from "next/headers";
import { MENTOR_COOKIE_NAME, verifyMentorToken } from "./mentor-auth";

export async function isMentorAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(MENTOR_COOKIE_NAME)?.value;
  return verifyMentorToken(token);
}
