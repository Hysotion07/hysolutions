export interface PaginationMeta {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AvatarConfig {
  preset:
    | 'classic_navy'
    | 'studio_creator'
    | 'tech_builder'
    | 'creative_spark'
    | 'minimal_pro'
    | 'warm_mentor'
    | 'bold_designer'
    | 'calm_strategist';
  style: '2d' | '3d';
  skin_tone: 'fair' | 'light' | 'medium' | 'tan' | 'brown' | 'deep';
  hair_style: 'short' | 'fade' | 'side_part' | 'wavy' | 'curly' | 'long' | 'bun' | 'bob' | 'ponytail' | 'none';
  hair_color: 'black' | 'espresso' | 'chestnut' | 'auburn' | 'blonde' | 'silver' | 'navy' | 'violet';
  expression: 'smile' | 'grin' | 'calm' | 'wink' | 'confident' | 'curious';
  clothing_style: 'blazer' | 'hoodie' | 'collar_shirt' | 'sweater' | 'tshirt' | 'kurta';
  clothing_color: 'navy' | 'royal' | 'slate' | 'emerald' | 'burgundy' | 'white' | 'amber' | 'indigo';
  accessory: 'none' | 'glasses' | 'round_glasses' | 'sunglasses' | 'headphones' | 'earrings' | 'cap';
  background:
    | 'navy_glow'
    | 'royal_mist'
    | 'ice_blue'
    | 'slate_soft'
    | 'emerald_breeze'
    | 'sunset_warm'
    | 'lavender_pop'
    | 'charcoal_pro'
    | 'solid_navy'
    | 'solid_royal'
    | 'solid_ice'
    | 'solid_white';
}

export interface NotificationPreferences {
  account_alerts: boolean;
  product_updates: boolean;
  promotional_emails: boolean;
  newsletter: boolean;
}

export interface User {
  id: string;
  full_name: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  email: string;
  email_verified?: boolean;
  role: string;
  is_staff: boolean;
  is_active: boolean;
  permissions: string[];
  phone?: string;
  company_name?: string;
  address?: string;
  gstin?: string;
  avatar_config?: AvatarConfig;
  theme_preference?: 'light' | 'dark' | 'system';
  notification_preferences?: NotificationPreferences;
  deletion_requested_at?: string | null;
  created_at?: string;
  updated_at?: string;
  last_login_at?: string;
}

export interface UserSession {
  id: string;
  ip_address: string;
  user_agent: string;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface AccountActivityItem {
  id: string;
  action: string;
  summary: string;
  ip_address: string;
  created_at: string;
}

export interface RoleDefinition {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_system: boolean;
  is_staff: boolean;
  permissions: string[];
}

export interface PermissionItem {
  key: string;
  module: string;
  label: string;
}

export interface ServiceItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  icon: string;
  short_description: string;
  full_description: string;
  features: string[];
  deliverables: string[];
  tech_stack: string[];
  starting_price?: number | null;
  currency: string;
  timeline_estimate: string;
  cover_image_url: string;
  is_featured: boolean;
  is_active: boolean;
  order: number;
  seo_title?: string;
  seo_description?: string;
  packages?: PackageItem[];
}

export interface PackageItem {
  id: string;
  name: string;
  slug: string;
  service_id?: string | null;
  tagline: string;
  price: number;
  currency: string;
  billing_cycle: 'one_time' | 'monthly' | 'quarterly' | 'yearly' | 'custom';
  features: string[];
  delivery_time: string;
  is_popular: boolean;
  is_active: boolean;
  order: number;
}

export interface PortfolioItem {
  id: string;
  title: string;
  slug: string;
  client_name: string;
  category: string;
  summary: string;
  challenge: string;
  solution: string;
  outcomes: string[];
  tech_stack: string[];
  cover_image_url: string;
  gallery_urls: string[];
  live_url: string;
  completion_year: string;
  featured: boolean;
  is_published: boolean;
  order: number;
}

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  category: string;
  excerpt: string;
  content: string;
  cover_image_url: string;
  tags: string[];
  author_name: string;
  read_time_minutes: number;
  status: 'draft' | 'published';
  published_at?: string | null;
  created_at?: string;
  seo_title?: string;
  seo_description?: string;
}

export interface TestimonialItem {
  id: string;
  author_name: string;
  role_title: string;
  company_name: string;
  quote: string;
  rating: number;
  avatar_url: string;
  is_published: boolean;
  order: number;
}

export interface EnquiryItem {
  id: string;
  reference_no: string;
  customer_id?: string | null;
  name: string;
  email: string;
  phone: string;
  company_name: string;
  service_id?: string | null;
  service_name: string;
  budget_range: string;
  timeline: string;
  subject: string;
  message: string;
  status: string;
  assigned_to?: string | null;
  internal_notes?: string;
  created_at: string;
}

export interface LineItem {
  description: string;
  quantity: number;
  unit_price: number;
  amount?: number;
}

export interface QuotationItem {
  id: string;
  quote_number: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  enquiry_id?: string | null;
  title: string;
  scope_summary: string;
  currency: string;
  items: LineItem[];
  subtotal: number;
  discount_amount: number;
  tax_rate_percent: number;
  tax_amount: number;
  total_amount: number;
  advance_percent: number;
  advance_amount: number;
  paid_amount: number;
  valid_until?: string | null;
  terms: string;
  status: string;
  customer_notes?: string;
  milestones?: Array<{ title: string; description?: string; amount?: number; order?: number }>;
  created_at: string;
}

export interface MilestoneItem {
  id: string;
  project_id: string;
  customer_id: string;
  title: string;
  description: string;
  amount: number;
  due_date?: string | null;
  status: string;
  payment_status?: string;
  order: number;
}

export interface TaskItem {
  id: string;
  project_id: string;
  project_code?: string;
  customer_id: string;
  milestone_id?: string | null;
  assignee_id?: string | null;
  assignee_name?: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_date?: string | null;
  visible_to_customer: boolean;
}

export interface DocumentItem {
  id: string;
  title: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  category: string;
  visibility: 'private' | 'public';
  customer_id?: string | null;
  project_id?: string | null;
  uploaded_by_name?: string;
  created_at: string;
}

export interface PaymentItem {
  id: string;
  payment_number: string;
  cf_order_id_local: string;
  cf_payment_id?: string | null;
  gateway: string;
  gateway_environment: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  quotation_id?: string | null;
  project_id?: string | null;
  invoice_id?: string | null;
  payment_type: string;
  description: string;
  amount: number;
  refunded_amount: number;
  currency: string;
  status: string;
  payment_method: string;
  paid_at?: string | null;
  created_at: string;
}

export interface RefundItem {
  id: string;
  refund_id_local: string;
  payment_id: string;
  payment_number: string;
  customer_name: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  created_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_number: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  project_id?: string | null;
  project_code?: string | null;
  currency: string;
  items: LineItem[];
  subtotal: number;
  discount_amount: number;
  tax_rate_percent: number;
  tax_amount: number;
  total_amount: number;
  amount_paid: number;
  refunded_amount: number;
  status: string;
  issue_date: string;
  due_date?: string | null;
  notes?: string;
}

export interface ProjectItem {
  id: string;
  project_code: string;
  title: string;
  description: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  quotation_id?: string | null;
  status: string;
  priority: string;
  progress_percent: number;
  budget_amount: number;
  paid_amount: number;
  currency: string;
  manager_id?: string | null;
  start_date?: string | null;
  target_end_date?: string | null;
  created_at: string;
  milestones?: MilestoneItem[];
  tasks?: TaskItem[];
  documents?: DocumentItem[];
  payments?: PaymentItem[];
  invoices?: InvoiceItem[];
}

export interface TicketMessage {
  sender_id: string;
  sender_name: string;
  sender_role: string;
  is_staff: boolean;
  is_internal: boolean;
  message: string;
  created_at: string;
}

export interface TicketItem {
  id: string;
  ticket_number: string;
  customer_id: string;
  customer_name: string;
  customer_email: string;
  project_id?: string | null;
  subject: string;
  category: string;
  priority: string;
  status: string;
  messages: TicketMessage[];
  created_at: string;
  updated_at: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  link: string;
  is_read: boolean;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  resource_type: string;
  resource_id?: string;
  actor_email: string;
  actor_role: string;
  summary: string;
  ip_address: string;
  created_at: string;
}

export interface SiteBundle {
  site_content: {
    business_settings?: Record<string, any>;
    seo_settings?: Record<string, any>;
    home_content?: Record<string, any>;
    about_content?: Record<string, any>;
    footer_content?: Record<string, any>;
  };
  services: ServiceItem[];
  packages: PackageItem[];
  portfolio: PortfolioItem[];
  testimonials: TestimonialItem[];
  blogs: BlogPost[];
}
