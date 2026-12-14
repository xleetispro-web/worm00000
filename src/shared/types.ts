export type CoinCode =
  | 'USDT_TRC20'
  | 'USDT_BEP20'
  | 'BTC'
  | 'BNB'
  | 'ETH'
  | 'SOL';

export type PlanId = 'monthly' | 'lifetime';

export type SubscriptionStatus = 'free' | 'pending' | 'pro';

export type PaymentStatus = 'pending' | 'verifying' | 'approved' | 'completed' | 'rejected';

export interface CoinConfig {
  code: CoinCode;
  name: string;
  symbol: string;
  network: string;
  warning: string;
  explorerName: string;
}

export interface LandingFeatureItem {
  title: string;
  description: string;
}

export interface LandingFaqItem {
  q: string;
  a: string;
}

export interface PublicSettings {
  brandName: string;
  logoUrl: string;
  heroBadge: string;
  heroHeadline: string;
  heroSubheadline: string;
  heroCtaText: string;
  landingFeatures: LandingFeatureItem[];
  landingFaqs: LandingFaqItem[];
  welcomeHeadline: string;
  welcomeSubtitle: string;
  freeTrialLimit: number;
  premiumPopupAfterPrompts: number;
  telegramUrl: string;
  monthlyPlanName: string;
  monthlyPrice: number;
  lifetimePlanName: string;
  lifetimePrice: number;
  supportChatEnabled: boolean;
  supportChatName: string;
  supportChatEta: string;
  supportChatWelcome: string;
  wallets: Record<CoinCode, string>;
}

export interface AdminSettings extends PublicSettings {
  systemPrompt: string;
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  subscriptionStatus: SubscriptionStatus;
  planType: PlanId | 'none';
  licenseKey: string | null;
  isBanned: boolean;
}

export interface SessionInfo {
  ipAddress: string;
  deviceFingerprint: string;
  promptsUsed: number;
  freeRemaining: number;
  subscriptionStatus: SubscriptionStatus;
  planType: PlanId | 'none';
  licenseKey: string | null;
  isBanned: boolean;
  account: AuthUser | null;
  publicSettings: PublicSettings;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface TrackedUser {
  id: number;
  account_id: number | null;
  account_name: string | null;
  account_email: string | null;
  registration_ip?: string | null;
  last_login_ip?: string | null;
  plan_expires_at?: string | null;
  ip_address: string;
  device_fingerprint: string;
  user_agent: string;
  prompts_used: number;
  last_prompt_text: string;
  first_seen_at: string;
  last_active_at: string;
  subscription_status: SubscriptionStatus;
  plan_type: PlanId | 'none';
  license_key: string | null;
  is_banned: number;
}

export interface RegisteredAccount {
  id: number;
  name: string;
  email: string;
  ip_address: string;
  registration_ip: string;
  last_login_ip: string;
  device_fingerprint: string;
  subscription_status: SubscriptionStatus;
  plan_type: PlanId | 'none';
  plan_expires_at: string | null;
  license_key: string | null;
  is_banned: number;
  created_at: string;
  last_login_at: string;
}

export interface PaymentOrder {
  id: number;
  order_code: string;
  user_id: number | null;
  account_id: number | null;
  account_email: string | null;
  ip_address: string;
  device_fingerprint: string;
  plan: PlanId;
  amount_usd: number;
  coin: CoinCode;
  wallet_address: string;
  tx_id: string;
  status: PaymentStatus;
  admin_note: string;
  license_key: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export interface PublicTrackedOrder {
  id: number;
  order_code: string;
  plan: PlanId;
  amount_usd: number;
  coin: CoinCode;
  wallet_address: string;
  tx_id: string;
  status: PaymentStatus;
  admin_note: string;
  license_key: string | null;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export interface SupportMessage {
  id: number;
  session_id: string;
  sender: 'user' | 'agent' | 'system';
  body: string;
  created_at: string;
}

export interface SupportChatSession {
  id: string;
  visitor_name: string;
  visitor_contact: string;
  topic: string;
  ip_address: string;
  device_fingerprint: string;
  account_email: string | null;
  status: 'open' | 'closed';
  created_at: string;
  updated_at: string;
  last_message?: string;
  unread_count?: number;
}

export type AdminRole = 'super_admin' | 'sub_admin';

export interface AiChatLogEntry {
  id: number;
  thread_id: string;
  user_id: number | null;
  account_id: number | null;
  user_name: string;
  user_email: string | null;
  ip_address: string;
  device_fingerprint: string;
  user_agent: string;
  subscription_status: SubscriptionStatus;
  prompt_text: string;
  response_text: string;
  model_name: string;
  created_at: string;
}

export interface AiChatLogUserSummary {
  identity_key: string;
  user_id: number | null;
  account_id: number | null;
  user_name: string;
  user_email: string | null;
  ip_address: string;
  device_fingerprint: string;
  user_agent: string;
  subscription_status: SubscriptionStatus;
  total_messages: number;
  thread_count: number;
  last_prompt: string;
  last_active_at: string;
}

export interface SubAdminAccount {
  id: number;
  name: string;
  username: string;
  is_active: number;
  notes: string;
  last_login_at: string | null;
  created_at: string;
}

export interface AuthLockoutRecord {
  bucket_key: string;
  scope: string;
  ip_address: string;
  target_identifier: string;
  failed_attempts: number;
  locked_until: string | null;
  retry_after_seconds: number;
  last_attempt_at: string;
}

export interface BlockedIpRecord {
  ip_address: string;
  reason: string;
  blocked_by: string;
  created_at: string;
}

export interface SecurityEventRecord {
  id: number;
  event_type: string;
  severity: 'info' | 'warning' | 'critical';
  scope: string;
  ip_address: string;
  target_identifier: string;
  user_agent: string;
  details: string;
  created_at: string;
}

export interface SecurityShieldSummary {
  stats: {
    activeLockouts: number;
    permanentlyBlocked: number;
    failedLast24h: number;
    criticalAlerts24h: number;
  };
  activeLockouts: AuthLockoutRecord[];
  blockedIps: BlockedIpRecord[];
  recentEvents: SecurityEventRecord[];
}

export interface AdminOverviewStats {
  totalUsers: number;
  guestIpsTracked: number;
  registeredAccounts: number;
  totalPrompts: number;
  totalChatLogs: number;
  activePro: number;
  pendingPayments: number;
  openSupportChats: number;
  activeSubAdmins: number;
  activeLockouts: number;
  blockedIpsCount: number;
  bannedUsers: number;
  recentPayments: PaymentOrder[];
  recentUsers: TrackedUser[];
}
