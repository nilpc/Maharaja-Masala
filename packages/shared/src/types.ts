import type {
  DeliveryAction,
  EnquiryCategory,
  EnquirySource,
  EnquiryStage,
  OrderStatusWithCancelled,
  PaymentKind,
  ProductCategory,
} from "./constants";

export interface CatalogProduct {
  id: string;
  group?: string;
  name: string;
  size: string;
  category: ProductCategory;
  description: string;
  ingredients?: string;
  storage?: string;
  featured?: boolean;
  hidden?: boolean;
  archived?: boolean;
  version?: number;
  image?: string | null;
}

export interface CustomerProfile {
  name?: string;
  phone?: string;
  street?: string;
  city?: string;
  pin?: string;
}

export interface CustomerPreferences {
  addresses?: CustomerProfile[];
  saved?: string[];
  emailUpdates?: boolean;
}

export interface PublicUser {
  email: string;
  profile: CustomerProfile;
  seller: boolean;
  deliveryPartner: boolean;
}

export interface SessionResponse {
  enabled: boolean;
  emailLogin: boolean;
  turnstileSiteKey?: string;
  emailTestMode?: boolean;
  emailUpdatesAvailable?: boolean;
  clientId: string;
  nonce: string;
  user: PublicUser | null;
}

export interface OrderLine {
  id: string;
  name: string;
  size: string;
  qty: number;
}

export interface DeliveryWindow {
  from: string;
  to: string;
}

export interface QuoteTerms extends DeliveryWindow {
  units: number[];
  tax: number;
  discount: number;
  freight: number;
  expiry: string;
  terms: string;
}

export interface QuoteVersion {
  terms: QuoteTerms;
  total: number;
  at: string;
}

export interface DiscussionEntry {
  by: string;
  message: string;
  at: string;
}

export interface PaymentEntry {
  amount: number;
  kind: PaymentKind | "Refund pending";
  method: "COD";
  at: string;
  receipt: string;
  reference: string;
}

export interface ShipmentEvent {
  status: string;
  at: string;
  reason?: string | null;
  proof?: string | null;
  window?: DeliveryWindow;
  retry?: boolean;
}

export interface ShipmentException {
  recipient: string;
  reason: string | null;
  at: string;
}

export interface ManualShipment {
  status: string;
  partner: string;
  acceptBy?: string;
  priority: "Standard" | "Urgent";
  businessPhone?: string;
  reference?: string;
  url?: string;
  number?: string;
  window: DeliveryWindow;
  events: ShipmentEvent[];
  exception?: ShipmentException;
  recipient?: string;
}

export interface ActivityEntry {
  status: string;
  at: string;
  actor?: string;
  feedback?: string;
  note?: string;
  price?: number | null;
  tracking?: string;
  note_changed?: boolean;
}

export interface TimelineEntry {
  label: string;
  at: string;
}

export interface NoticeEntry {
  event: string;
  delivery: string;
  revision: number;
}

export interface OrderRecord {
  id: string;
  created: string;
  updated?: string;
  email?: string;
  contact: Required<CustomerProfile> | Partial<CustomerProfile>;
  lines: OrderLine[];
  status: OrderStatusWithCancelled;
  price: number | null;
  tracking: string;
  internal_note?: string;
  revision: number;
  cancellation: "" | "Requested" | "Approved" | "Declined";
  manual_workflow: boolean;
  mock_shipment?: ManualShipment | null;
  manual_shipment?: ManualShipment | null;
  quote_window?: QuoteTerms | null;
  quotes?: QuoteVersion[];
  discussion?: DiscussionEntry[];
  reschedule?: DeliveryWindow | null;
  payments?: PaymentEntry[];
  activity?: ActivityEntry[];
  timeline?: TimelineEntry[];
  notices?: NoticeEntry[];
  cod_amount?: number | null;
  cash_status?: string | null;
}

export interface SellerOrdersSummary {
  period_total: string | number;
  delivered: string | number;
  revenue: string | number;
  outstanding: string | number;
  cancelled: string | number;
  received: string | number;
  active: string | number;
  completed: string | number;
  requests: string | number;
  top: Array<[string, number]> | null;
}

export interface EnquiryRecord {
  id: string;
  source: EnquirySource;
  category: EnquiryCategory;
  name: string;
  city: string;
  email: string;
  message: string;
  created: string;
  stage: EnquiryStage;
  memo: string;
  followup: string | null;
}

export interface DeliveryPartner {
  id: string;
  name: string;
  business_phone: string;
  email: string;
  active: boolean;
  available: boolean;
}

export interface PartnerPerformance {
  name: string;
  customer_id: string;
  jobs: string | number;
  delivered: string | number;
  returned: string | number;
  rejected: string | number;
  outstanding: string | number;
  settled: string | number;
}

export interface OverviewResponse {
  metrics: Array<{ status: string; count: string | number; value: string | number }>;
  summary: {
    failed: string | number;
    unassigned: string | number;
    cancellations: string | number;
    enquiries: string | number;
    mail: string | number;
    pins: string;
  };
}

export interface ReportSection {
  key: string;
  title: string;
  columns: string[];
  money: number[];
  note: string;
  rows: Array<Array<string | number | null>>;
}

export interface ReportStats {
  orders: number;
  delivered: number;
  buyers: number;
  gross: number;
  refunds: number;
  collected: number;
  settled: number;
  due: number;
  net: number;
}

export interface ReportResponse {
  from: string | null;
  to: string | null;
  scope: string;
  stats: ReportStats;
  sections: ReportSection[];
}

export interface DeviceSession {
  device_id: string;
  device: string;
  started: string;
  seen: string;
  current: boolean;
}

export interface AuditRecord {
  action: string;
  created: string;
  target: string;
  email: string | null;
}

export interface CustomerSummary {
  email: string;
  name: string | null;
  city: string | null;
  orders: string | number;
  latest: string;
}

export interface DeliveryActionPayload {
  id: string;
  revision: number;
  action: DeliveryAction;
  partnerAccount?: string;
  priority?: "Standard" | "Urgent";
  reference?: string;
  url?: string;
  note?: string;
  reason?: string;
  from?: string;
  to?: string;
  cash?: number;
  method?: "COD";
  recipient?: string;
  otp?: string;
  early?: string;
  approval?: string;
}
