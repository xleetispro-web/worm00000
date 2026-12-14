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
  telegramUsername: string;
  subscriptionStatus: SubscriptionStatus;
  planType: PlanId | 'none';
  licenseKey: string | null;
  trialKey: string | null;
  trialKeyClaimed: boolean;
  trialPromptsRemaining: number;
  isBanned: boolean;
}

export type LicenseKeyType = 'trial' | 'monthly' | 'lifetime' | 'custom';
export type LicenseKeyStatus = 'pending' | 'active' | 'expired' | 'revoked';

export interface LicenseKeyRecord {
  id: number;
  key_code: string;
  key_type: LicenseKeyType;
  status: LicenseKeyStatus;
  account_id: number | null;
  user_email: string;
  duration_days: number | null;
  prompts_limit: number | null;
  prompts_used: number;
  tokens_used: number;
  source: string;
  tx_id: string | null;
  expires_at: string | null;
  activated_at: string | null;
  created_at: string;
}

export interface PaymentWatchStatus {
  watchId: string;
  status: 'waiting' | 'confirmed' | 'expired';
  plan: PlanId;
  coin: CoinCode;
  amountUsd: number;
  walletAddress: string;
  confirmations: number;
  licenseKey: string | null;
  licenseStatus?: LicenseKeyStatus | null;
  txId: string | null;
  expiresAt: string;
  checkedAt: string;
}

export interface SessionInfo {
  ipAddress: string;
  deviceFingerprint: string;
  promptsUsed: number;
  freeRemaining: number;
  trialKey: string | null;
  trialKeyClaimed: boolean;
  canGenerateFreeTrial: boolean;
  trialExhausted: boolean;
  trialPromptsRemaining: number;
  pendingLicenseKey: string | null;
  subscriptionStatus: SubscriptionStatus;
  planType: PlanId | 'none';
  licenseKey: string | null;
  engineUnlocked: boolean;
  activeLicense: {
    keyCode: string;
    keyType: LicenseKeyType;
    status: LicenseKeyStatus;
    promptsLimit: number | null;
    promptsUsed: number;
    tokensUsed: number;
    expiresAt: string | null;
  } | null;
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
  telegram_username?: string | null;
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
  trial_key?: string | null;
  trial_prompts_remaining?: number;
  is_banned: number;
}

export interface RegisteredAccount {
  id: number;
  name: string;
  email: string;
  telegram_username: string;
  ip_address: string;
  registration_ip: string;
  last_login_ip: string;
  device_fingerprint: string;
  subscription_status: SubscriptionStatus;
  plan_type: PlanId | 'none';
  plan_expires_at: string | null;
  license_key: string | null;
  trial_key: string | null;
  trial_key_claimed?: number;
  trial_prompts_remaining: number;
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

export interface UserOrderItem {
  id: string;
  planLabel: string;
  keyType: LicenseKeyType;
  licenseKey: string | null;
  status: 'active' | 'pending' | 'expired' | 'revoked';
  promptsUsed: number;
  promptsLimit: number | null;
  promptsRemaining: number | null;
  expiresAt: string | null;
  createdAt: string;
  source: string;
  amountUsd: number | null;
  coin: CoinCode | null;
}

export interface UserOrdersSummary {
  currentPlanLabel: string;
  subscriptionStatus: SubscriptionStatus;
  activeOrPendingKey: string | null;
  activeOrPendingStatus: 'active' | 'pending' | 'expired' | 'revoked' | 'none';
  remainingPrompts: number | null;
  expiresAt: string | null;
  orders: UserOrderItem[];
}

export interface TrialAbuseAlert {
  id: number;
  original_account_id: number | null;
  original_email: string;
  duplicate_account_id: number | null;
  duplicate_email: string;
  ip_address: string;
  device_fingerprint: string;
  matched_on: 'device' | 'ip' | 'both';
  status: 'open' | 'banned' | 'blocked' | 'dismissed';
  action_taken: string;
  created_at: string;
  resolved_at: string | null;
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
  telegram_username?: string | null;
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
  pendingLicenseKeys?: number;
  unresolvedAbuseAlerts?: number;
  openSupportChats: number;
  activeSubAdmins: number;
  activeLockouts: number;
  blockedIpsCount: number;
  bannedUsers: number;
  recentPayments: PaymentOrder[];
  recentUsers: TrackedUser[];
}

export type SecretSource = 'admin_panel' | 'env' | 'none';

export interface AdminApiKeysState {
  activeEngine: string;
  maxOutputTokens: number;
  venice: {
    configured: boolean;
    source: SecretSource;
    maskedKey: string;
    baseUrl: string;
    model: string;
  };
  openAi: {
    configured: boolean;
    source: SecretSource;
    maskedKey: string;
    baseUrl: string;
    model: string;
  };
  tronGrid: {
    configured: boolean;
    source: SecretSource;
    maskedKey: string;
  };
  gemini: {
    configured: boolean;
    source: SecretSource;
    maskedKey: string;
  };
}

export interface AdminApiKeysUpdatePayload {
  veniceApiKey?: string;
  veniceBaseUrl?: string;
  veniceModel?: string;
  clearVeniceApiKey?: boolean;
  openAiApiKey?: string;
  openAiBaseUrl?: string;
  openAiModel?: string;
  clearOpenAiApiKey?: boolean;
  tronGridApiKey?: string;
  clearTronGridApiKey?: boolean;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
}

