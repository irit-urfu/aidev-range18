export interface Registration {
  name: string;
  email: string;
  password: string;
}

export interface AccountName {
  name: string;
}

export interface ApiError {
  error: {
    code: string;
    fields?: Record<string, string>;
  };
}

export const minimumPasswordLength = 8;

export const authPath = {
  register: "/api/v1/auth/register",
  confirm: "/api/v1/auth/confirm-email",
  login: "/api/v1/auth/login",
  session: "/api/v1/auth/session",
  logout: "/api/v1/auth/logout",
} as const;
