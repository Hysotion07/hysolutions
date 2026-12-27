from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


def _check_password_strength(value: str) -> str:
    if len(value) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Password must be 72 bytes or fewer.")
    if not any(c.isalpha() for c in value) or not any(c.isdigit() for c in value):
        raise ValueError("Password must include at least one letter and one number.")
    return value


# ---------------- Auth & Users ----------------


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    phone: str = Field(default="", max_length=24)
    company_name: str = Field(default="", max_length=120)
    marketing_consent: bool = False

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _check_password_strength(v)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=10)


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=10)
    new_password: str = Field(min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _check_password_strength(v)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8, max_length=72)

    @field_validator("new_password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _check_password_strength(v)


AvatarPreset = Literal[
    "classic_navy",
    "studio_creator",
    "tech_builder",
    "creative_spark",
    "minimal_pro",
    "warm_mentor",
    "bold_designer",
    "calm_strategist",
]

AvatarStyle = Literal["2d", "3d"]

AvatarSkinTone = Literal["fair", "light", "medium", "tan", "brown", "deep"]

AvatarHairStyle = Literal[
    "short",
    "fade",
    "side_part",
    "wavy",
    "curly",
    "long",
    "bun",
    "bob",
    "ponytail",
    "none",
]

AvatarHairColor = Literal[
    "black",
    "espresso",
    "chestnut",
    "auburn",
    "blonde",
    "silver",
    "navy",
    "violet",
]

AvatarExpression = Literal["smile", "grin", "calm", "wink", "confident", "curious"]

AvatarClothingStyle = Literal["blazer", "hoodie", "collar_shirt", "sweater", "tshirt", "kurta"]

AvatarClothingColor = Literal["navy", "royal", "slate", "emerald", "burgundy", "white", "amber", "indigo"]

AvatarAccessory = Literal["none", "glasses", "round_glasses", "sunglasses", "headphones", "earrings", "cap"]

AvatarBackground = Literal[
    "navy_glow",
    "royal_mist",
    "ice_blue",
    "slate_soft",
    "emerald_breeze",
    "sunset_warm",
    "lavender_pop",
    "charcoal_pro",
    "solid_navy",
    "solid_royal",
    "solid_ice",
    "solid_white",
]

ThemePreference = Literal["light", "dark", "system"]


class AvatarConfig(BaseModel):
    preset: AvatarPreset = "classic_navy"
    style: AvatarStyle = "3d"
    skin_tone: AvatarSkinTone = "medium"
    hair_style: AvatarHairStyle = "short"
    hair_color: AvatarHairColor = "black"
    expression: AvatarExpression = "smile"
    clothing_style: AvatarClothingStyle = "blazer"
    clothing_color: AvatarClothingColor = "navy"
    accessory: AvatarAccessory = "none"
    background: AvatarBackground = "navy_glow"


class NotificationPreferences(BaseModel):
    account_alerts: bool = True
    product_updates: bool = True
    promotional_emails: bool = False
    newsletter: bool = False


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    first_name: str | None = Field(default=None, min_length=1, max_length=60)
    last_name: str | None = Field(default=None, max_length=60)
    display_name: str | None = Field(default=None, max_length=80)
    phone: str | None = Field(default=None, max_length=24)
    company_name: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=300)
    gstin: str | None = Field(default=None, max_length=32)
    avatar_config: AvatarConfig | None = None
    theme_preference: ThemePreference | None = None
    notification_preferences: NotificationPreferences | None = None


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=10, max_length=256)


class VerifyFirebaseEmailRequest(BaseModel):
    id_token: str = Field(min_length=20, max_length=8192)
    full_name: str | None = Field(default=None, max_length=120)
    marketing_consent: bool | None = None


EmailTemplateName = Literal[
    "hy-welcome-verified",
    "hy-followup-01",
    "hy-followup-02",
    "hy-promotion",
    "hy-service-announcement",
    "hy-password-changed",
]

EmailCampaignType = Literal[
    "promotion",
    "service_announcement",
    "website_update",
    "offer",
    "newsletter",
]

EmailRecipientMode = Literal[
    "consented_all",
    "promotional",
    "newsletter",
    "product_updates",
    "verified_customers",
    "selected_users",
    "manual_emails",
    "resend_audience",
]


class EmailCampaignCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    campaign_type: EmailCampaignType = "promotion"
    template_name: EmailTemplateName = "hy-promotion"
    subject: str = Field(min_length=2, max_length=180)
    campaign_title: str = Field(min_length=2, max_length=160)
    campaign_description: str = Field(min_length=2, max_length=4000)
    custom_html_note: str = Field(default="", max_length=2000)
    banner_url: str = Field(default="", max_length=1000)
    campaign_url: str = Field(default="https://hysolutions.co.in/", max_length=1000)
    button_text: str = Field(default="EXPLORE HY SOLUTIONS", min_length=1, max_length=60)
    recipient_mode: EmailRecipientMode = "consented_all"
    selected_user_ids: list[str] = Field(default_factory=list, max_length=250)
    manual_emails: list[EmailStr] = Field(default_factory=list, max_length=250)
    manual_consent_confirmed: bool = False
    use_resend_broadcast: bool = False
    resend_audience_id: str = Field(default="", max_length=128)


class EmailCampaignUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    campaign_type: EmailCampaignType | None = None
    template_name: EmailTemplateName | None = None
    subject: str | None = Field(default=None, min_length=2, max_length=180)
    campaign_title: str | None = Field(default=None, min_length=2, max_length=160)
    campaign_description: str | None = Field(default=None, min_length=2, max_length=4000)
    custom_html_note: str | None = Field(default=None, max_length=2000)
    banner_url: str | None = Field(default=None, max_length=1000)
    campaign_url: str | None = Field(default=None, max_length=1000)
    button_text: str | None = Field(default=None, min_length=1, max_length=60)
    recipient_mode: EmailRecipientMode | None = None
    selected_user_ids: list[str] | None = Field(default=None, max_length=250)
    manual_emails: list[EmailStr] | None = Field(default=None, max_length=250)
    manual_consent_confirmed: bool | None = None
    use_resend_broadcast: bool | None = None
    resend_audience_id: str | None = Field(default=None, max_length=128)


class EmailTemplatePreviewRequest(BaseModel):
    template_name: EmailTemplateName
    subject: str | None = Field(default=None, max_length=180)
    first_name: str = Field(default="Aarav", max_length=60)
    campaign_title: str = Field(default="", max_length=160)
    campaign_description: str = Field(default="", max_length=4000)
    banner_url: str = Field(default="", max_length=1000)
    campaign_url: str = Field(default="https://hysolutions.co.in/", max_length=1000)
    button_text: str = Field(default="EXPLORE HY SOLUTIONS", max_length=60)


class EmailTestSendRequest(BaseModel):
    to_email: EmailStr
    first_name: str = Field(default="Admin", max_length=60)


class EmailCampaignSendConfirmRequest(BaseModel):
    confirm: bool = False
    confirmation_phrase: str = Field(default="", max_length=32)


class EmailCampaignScheduleRequest(BaseModel):
    scheduled_at: datetime
    confirm: bool = False
    confirmation_phrase: str = Field(default="", max_length=32)


class EmailUnsubscribeRequest(BaseModel):
    token: str = Field(min_length=10, max_length=1024)


class ResendAudienceSyncRequest(BaseModel):
    segment_id: str = Field(default="", max_length=128)


class AccountDeletionRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    reason: str = Field(default="", max_length=500)


class AdminUserCreateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    role: str = Field(min_length=2, max_length=60)
    phone: str = Field(default="", max_length=24)
    company_name: str = Field(default="", max_length=120)
    is_active: bool = True

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        return _check_password_strength(v)


class AdminUserUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: str | None = Field(default=None, min_length=2, max_length=60)
    phone: str | None = Field(default=None, max_length=24)
    company_name: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=300)
    is_active: bool | None = None


class RoleUpsertRequest(BaseModel):
    slug: str | None = Field(default=None, min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=300)
    is_staff: bool = True
    permissions: list[str] = Field(default_factory=list)


# ---------------- Catalog & CMS ----------------


class ServicePayload(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(default=None, max_length=140)
    category: str = Field(default="Web Development", max_length=80)
    icon: str = Field(default="code", max_length=60)
    short_description: str = Field(min_length=5, max_length=300)
    full_description: str = Field(default="", max_length=8000)
    features: list[str] = Field(default_factory=list)
    deliverables: list[str] = Field(default_factory=list)
    tech_stack: list[str] = Field(default_factory=list)
    starting_price: float | None = Field(default=None, ge=0)
    currency: str = Field(default="INR", max_length=8)
    timeline_estimate: str = Field(default="", max_length=80)
    cover_image_url: str = Field(default="", max_length=500)
    is_featured: bool = False
    is_active: bool = True
    order: int = 0
    seo_title: str = Field(default="", max_length=160)
    seo_description: str = Field(default="", max_length=320)


class PackagePayload(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str | None = Field(default=None, max_length=120)
    service_id: str | None = None
    tagline: str = Field(default="", max_length=200)
    price: float = Field(ge=0)
    currency: str = Field(default="INR", max_length=8)
    billing_cycle: Literal["one_time", "monthly", "quarterly", "yearly", "custom"] = "one_time"
    features: list[str] = Field(default_factory=list)
    delivery_time: str = Field(default="", max_length=80)
    is_popular: bool = False
    is_active: bool = True
    order: int = 0


class PortfolioPayload(BaseModel):
    title: str = Field(min_length=2, max_length=140)
    slug: str | None = Field(default=None, max_length=160)
    client_name: str = Field(default="", max_length=120)
    category: str = Field(default="Web Platform", max_length=80)
    summary: str = Field(min_length=5, max_length=400)
    challenge: str = Field(default="", max_length=4000)
    solution: str = Field(default="", max_length=4000)
    outcomes: list[str] = Field(default_factory=list)
    tech_stack: list[str] = Field(default_factory=list)
    cover_image_url: str = Field(default="", max_length=500)
    gallery_urls: list[str] = Field(default_factory=list)
    live_url: str = Field(default="", max_length=500)
    completion_year: str = Field(default="", max_length=10)
    featured: bool = False
    is_published: bool = True
    order: int = 0


class BlogPayload(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    slug: str | None = Field(default=None, max_length=200)
    category: str = Field(default="Engineering", max_length=80)
    excerpt: str = Field(min_length=10, max_length=400)
    content: str = Field(min_length=20, max_length=50000)
    cover_image_url: str = Field(default="", max_length=500)
    tags: list[str] = Field(default_factory=list)
    author_name: str = Field(default="HY Solution Team", max_length=100)
    read_time_minutes: int = Field(default=5, ge=1, le=60)
    status: Literal["draft", "published"] = "draft"
    order: int = 0
    seo_title: str = Field(default="", max_length=160)
    seo_description: str = Field(default="", max_length=320)


class TestimonialPayload(BaseModel):
    author_name: str = Field(min_length=2, max_length=100)
    role_title: str = Field(default="", max_length=120)
    company_name: str = Field(default="", max_length=120)
    quote: str = Field(min_length=10, max_length=1000)
    rating: int = Field(default=5, ge=1, le=5)
    avatar_url: str = Field(default="", max_length=500)
    is_published: bool = True
    order: int = 0


class SiteContentUpdatePayload(BaseModel):
    data: dict[str, Any]


class CatalogReorderPayload(BaseModel):
    ordered_ids: list[str] = Field(min_length=1, max_length=200)


# ---------------- Enquiries & Quotations ----------------


class EnquiryCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str = Field(default="", max_length=24)
    company_name: str = Field(default="", max_length=120)
    service_id: str | None = None
    service_name: str = Field(default="", max_length=120)
    package_id: str | None = None
    budget_range: str = Field(default="", max_length=80)
    timeline: str = Field(default="", max_length=80)
    subject: str = Field(min_length=3, max_length=160)
    message: str = Field(min_length=10, max_length=4000)


class EnquiryUpdateRequest(BaseModel):
    status: Literal["new", "in_review", "qualified", "quoted", "closed", "archived"] | None = None
    assigned_to: str | None = None
    internal_notes: str | None = Field(default=None, max_length=3000)


class LineItemSchema(BaseModel):
    description: str = Field(min_length=1, max_length=300)
    quantity: float = Field(gt=0, le=10000)
    unit_price: float = Field(ge=0)


class QuoteMilestoneInput(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=600)
    amount: float = Field(default=0, ge=0)
    order: int = 1


class QuotationCreateRequest(BaseModel):
    customer_id: str
    enquiry_id: str | None = None
    service_id: str | None = None
    title: str = Field(min_length=3, max_length=180)
    scope_summary: str = Field(default="", max_length=4000)
    currency: str = Field(default="INR", max_length=8)
    items: list[LineItemSchema] = Field(min_length=1)
    discount_amount: float = Field(default=0.0, ge=0)
    tax_rate_percent: float = Field(default=18.0, ge=0, le=50)
    advance_percent: float = Field(default=50.0, ge=0, le=100)
    valid_until: datetime | None = None
    terms: str = Field(default="", max_length=3000)
    milestones: list[QuoteMilestoneInput] = Field(default_factory=list)
    send_immediately: bool = False


class QuotationUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=180)
    scope_summary: str | None = Field(default=None, max_length=4000)
    items: list[LineItemSchema] | None = Field(default=None, min_length=1)
    discount_amount: float | None = Field(default=None, ge=0)
    tax_rate_percent: float | None = Field(default=None, ge=0, le=50)
    advance_percent: float | None = Field(default=None, ge=0, le=100)
    valid_until: datetime | None = None
    terms: str | None = Field(default=None, max_length=3000)
    milestones: list[QuoteMilestoneInput] | None = None
    status: Literal["draft", "sent", "approved", "revision_requested", "rejected", "expired"] | None = None


class QuotationDecisionRequest(BaseModel):
    decision: Literal["approve", "reject", "request_revision"]
    notes: str = Field(default="", max_length=1500)


class QuotationSendRequest(BaseModel):
    notes: str = Field(default="", max_length=1000)


class QuotationReviseRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=180)
    scope_summary: str | None = Field(default=None, max_length=4000)
    items: list[LineItemSchema] | None = Field(default=None, min_length=1)
    discount_amount: float | None = Field(default=None, ge=0)
    tax_rate_percent: float | None = Field(default=None, ge=0, le=50)
    advance_percent: float | None = Field(default=None, ge=0, le=100)
    valid_until: datetime | None = None
    terms: str | None = Field(default=None, max_length=3000)
    milestones: list[QuoteMilestoneInput] | None = None
    reason: str = Field(default="", max_length=500)


# ---------------- Projects, Milestones, Tasks ----------------


class ProjectCreateRequest(BaseModel):
    title: str = Field(min_length=3, max_length=180)
    description: str = Field(default="", max_length=4000)
    customer_id: str
    enquiry_id: str | None = None
    quotation_id: str | None = None
    service_id: str | None = None
    status: Literal["planning", "in_progress", "on_hold", "review", "completed", "cancelled"] = "planning"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    budget_amount: float = Field(default=0.0, ge=0)
    currency: str = Field(default="INR", max_length=8)
    manager_id: str | None = None
    start_date: datetime | None = None
    target_end_date: datetime | None = None


class ProjectUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=180)
    description: str | None = Field(default=None, max_length=4000)
    status: Literal["planning", "in_progress", "on_hold", "review", "completed", "cancelled"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    progress_percent: int | None = Field(default=None, ge=0, le=100)
    budget_amount: float | None = Field(default=None, ge=0)
    manager_id: str | None = None
    start_date: datetime | None = None
    target_end_date: datetime | None = None


class MilestoneCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=1000)
    amount: float = Field(default=0.0, ge=0)
    due_date: datetime | None = None
    status: Literal["pending", "in_progress", "review", "completed"] = "pending"
    order: int = 1


class MilestoneUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    amount: float | None = Field(default=None, ge=0)
    due_date: datetime | None = None
    status: Literal["pending", "in_progress", "review", "completed"] | None = None
    order: int | None = None


class TaskCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=180)
    description: str = Field(default="", max_length=2000)
    milestone_id: str | None = None
    assignee_id: str | None = None
    status: Literal["todo", "in_progress", "review", "done"] = "todo"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due_date: datetime | None = None
    visible_to_customer: bool = True


class TaskUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=180)
    description: str | None = Field(default=None, max_length=2000)
    milestone_id: str | None = None
    assignee_id: str | None = None
    status: Literal["todo", "in_progress", "review", "done"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    due_date: datetime | None = None
    visible_to_customer: bool | None = None


# ---------------- Payments, Refunds, Invoices ----------------


class CreatePaymentOrderRequest(BaseModel):
    quotation_id: str | None = None
    project_id: str | None = None
    milestone_id: str | None = None
    invoice_id: str | None = None
    payment_type: Literal["advance", "milestone", "final", "invoice", "custom"] = "advance"
    amount: float | None = Field(default=None, gt=0)
    description: str = Field(default="", max_length=200)


class RefundCreateRequest(BaseModel):
    amount: float = Field(gt=0)
    reason: str = Field(min_length=3, max_length=300)


class InvoiceCreateRequest(BaseModel):
    customer_id: str
    project_id: str | None = None
    quotation_id: str | None = None
    currency: str = Field(default="INR", max_length=8)
    items: list[LineItemSchema] = Field(min_length=1)
    discount_amount: float = Field(default=0.0, ge=0)
    tax_rate_percent: float = Field(default=18.0, ge=0, le=50)
    due_date: datetime | None = None
    notes: str = Field(default="", max_length=2000)
    status: Literal["draft", "issued", "partially_paid", "paid", "void"] = "issued"


class InvoiceUpdateRequest(BaseModel):
    status: Literal["draft", "issued", "partially_paid", "paid", "void", "refunded"] | None = None
    due_date: datetime | None = None
    notes: str | None = Field(default=None, max_length=2000)
    amount_paid: float | None = Field(default=None, ge=0)


# ---------------- Support & Notifications ----------------


class TicketCreateRequest(BaseModel):
    subject: str = Field(min_length=3, max_length=180)
    message: str = Field(min_length=10, max_length=4000)
    category: Literal["general", "technical", "billing", "project", "feature_request"] = "general"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    project_id: str | None = None


class TicketReplyRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    is_internal: bool = False


class TicketUpdateRequest(BaseModel):
    status: Literal["open", "in_progress", "waiting_customer", "resolved", "closed"] | None = None
    priority: Literal["low", "medium", "high", "urgent"] | None = None
    assigned_to: str | None = None


class NotificationBroadcastRequest(BaseModel):
    title: str = Field(min_length=2, max_length=140)
    message: str = Field(min_length=3, max_length=1000)
    category: str = Field(default="announcement", max_length=40)
    link: str = Field(default="", max_length=200)
    target_user_ids: list[str] = Field(default_factory=list)
    target_role: str | None = None
    send_email_alert: bool = False
