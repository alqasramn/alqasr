export type UserRole = 'ADMIN' | 'SALESMAN';

export interface AuthUser {
  id: number;
  username: string;
  name: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
