/** Public surface of the auth feature. */
export { LoginForm } from "./components/login-form";
export { LogoutButton } from "./components/logout-button";
export {
  loginAction,
  logoutAction,
  linkedAccountsAction,
  switchAccountAction,
  existingAccountAction,
  sendOtpAction,
  verifyOtpAction,
  forgotPasswordAction,
  resetPasswordAction,
  type ActionState,
} from "./actions";
export { roleName, type LoginSurface, type AuthResult } from "./types";
export type { LinkedAccount } from "./services/linked-accounts.service";
export {
  existingAccountNote,
  type AccountSide,
  type ExistingAccount,
} from "./lib/account-match";
export { useExistingAccount } from "./use-existing-account";
