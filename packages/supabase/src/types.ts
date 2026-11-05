/**
 * @name JWTUserData
 * @description The user data mapped from the JWT claims.
 */
export type JWTUserData = {
  email: string | undefined;
  id: string;
};
