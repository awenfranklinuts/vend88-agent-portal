import type { ComponentType } from "react";
import { hasPermission, canSeeAllTeams, type AdminProfile } from "@/context/AuthContext";
import {
  AdminIcon,
  AgentIcon,
  AiIcon,
  BlogIcon,
  BroadcastIcon,
  BusinessIcon,
  CustomersIcon,
  HqIcon,
  InquiryIcon,
  ListsIcon,
  QuotationIcon,
  RegistrationIcon,
  ReportsIcon,
  SettingsIcon,
  TemplateIcon,
  TicketIcon,
} from "@/components/icons/AdminModuleIcons";

/**
 * Single source of truth for admin modules.
 *
 * The sidebar, the dashboard home cards and the admin permission editor all
 * read from this list. To add a module: add an entry here, create its page
 * under app/admin, and gate that page with hasPermission(adminProfile, <permission>).
 *
 * The same registry serves team users (BDMs, agents, organisation members):
 * they simply hold fewer permissions, and the API scopes what each screen
 * returns. Nothing here needs to know which kind of user is looking.
 */

export interface LocalizedText {
  en: string;
  zh: string;
}

export type AdminSectionId = "sales" | "accounts" | "insights" | "website" | "ai" | "system";

export const ADMIN_SECTIONS: { id: AdminSectionId; label: LocalizedText }[] = [
  { id: "sales", label: { en: "Sales", zh: "销售" } },
  { id: "accounts", label: { en: "Accounts", zh: "账户" } },
  { id: "insights", label: { en: "Insights", zh: "数据洞察" } },
  { id: "website", label: { en: "Website", zh: "网站" } },
  { id: "ai", label: { en: "AI", zh: "人工智能" } },
  { id: "system", label: { en: "System", zh: "系统" } },
];

export interface AdminSubModule {
  label: LocalizedText;
  href: string;
  icon: ComponentType;
  permission: string;
}

export interface AdminModule {
  id: string;
  section: AdminSectionId;
  label: LocalizedText;
  description: LocalizedText;
  href: string;
  icon: ComponentType;
  /** Required for modules without children. Modules with children are visible if any child is. */
  permission?: string;
  /**
   * Lets a user with only read access into the module. The permission editor
   * still stores `permission`; this only widens who can open the page.
   */
  viewPermission?: string;
  children?: AdminSubModule[];
  /** Permission cannot be granted to regular admins (super admins always have it). */
  superAdminOnly?: boolean;
  /** Only for team users - administrators (who see every team) don't need it. */
  teamOnly?: boolean;
  /** Only for administrators - team users never see it, whatever permissions
   *  their role carries. */
  internalOnly?: boolean;
  /** Not offered in the admin permission editor (implied by another permission). */
  editorHidden?: boolean;
}

export const ADMIN_MODULES: AdminModule[] = [
  // Sales
  {
    id: "inquiries",
    section: "sales",
    label: { en: "Inquiry Management", zh: "咨询管理" },
    description: {
      en: "View and manage customer and lead inquiries submitted from pospal.com.au and vendpos.com.au.",
      zh: "查看和管理来自 pospal.com.au 和 vendpos.com.au 的客户与潜在客户咨询。",
    },
    href: "/admin/inquiries",
    icon: InquiryIcon,
    permission: "manage_inquiries",
    // Inquiries arrive from the public sites and are triaged by Vend88, not by
    // the teams selling to them.
    internalOnly: true,
  },
  {
    id: "quotations",
    section: "sales",
    label: { en: "Quotation Management", zh: "报价管理" },
    description: {
      en: "Create, send, and track quotations for customers.",
      zh: "创建、发送和跟踪客户报价。",
    },
    href: "/admin/quotations",
    icon: QuotationIcon,
    permission: "manage_quotations",
  },
  {
    id: "broadcast",
    section: "sales",
    label: { en: "Promotion Broadcast", zh: "促销群发" },
    description: {
      en: "Write a promotion and send it to stores' WeChat and WhatsApp groups.",
      zh: "编写促销信息，并发送到店铺的微信群和 WhatsApp 群。",
    },
    href: "/admin/broadcast",
    icon: BroadcastIcon,
    // Super admins have it; admins only when granted. Administrators only
    // (the API enforces both).
    permission: "manage_broadcast",
    internalOnly: true,
  },
  {
    id: "tickets",
    section: "sales",
    label: { en: "Support Tickets", zh: "客服工单" },
    description: {
      en: "Help customers who asked for a person in their WeChat or WhatsApp group.",
      zh: "处理客户在微信群或 WhatsApp 群中提出的人工服务请求。",
    },
    href: "/admin/tickets",
    icon: TicketIcon,
    // The same people who answer website chats, so it rides on their permission
    permission: "manage_ai",
    internalOnly: true,
    editorHidden: true,
  },

  // Accounts
  {
    id: "businesses",
    section: "accounts",
    label: { en: "Store Management", zh: "店铺管理" },
    description: {
      en: "Manage all stores and locations. View, add, edit, and monitor store information.",
      zh: "管理所有店铺和地点。查看、添加、编辑和监控店铺信息。",
    },
    href: "/admin/businesses",
    icon: BusinessIcon,
    permission: "manage_businesses",
    viewPermission: "view_businesses",
  },
  {
    id: "hq",
    section: "accounts",
    label: { en: "HQ Management", zh: "总部管理" },
    description: {
      en: "Group a customer's stores under one head office so they can request and transfer stock between each other.",
      zh: "将同一客户的多家店铺归入一个总部，使其可以相互申请和调拨库存。",
    },
    href: "/admin/hq",
    icon: HqIcon,
    // Changing membership is administrators only (the API enforces it); team
    // users can open the page read-only to see the groups their stores are in.
    permission: "manage_businesses",
    viewPermission: "view_businesses",
    // Rides on the Store Management permission rather than adding its own toggle
    editorHidden: true,
  },
  {
    id: "customers",
    section: "accounts",
    label: { en: "Customer Management", zh: "客户管理" },
    description: {
      en: "Manage all POS customers. View, add, edit, and monitor customer information.",
      zh: "管理所有POS客户。查看、添加、编辑和监控客户信息。",
    },
    href: "/admin/customers",
    icon: CustomersIcon,
    permission: "manage_customers",
    viewPermission: "view_customers",
  },
  {
    id: "teams",
    section: "accounts",
    label: { en: "Team Management", zh: "团队管理" },
    description: {
      en: "Manage partner organisations, individual agents and internal sales teams, their members, and which clients belong to each.",
      zh: "管理合作组织、独立代理和内部销售团队及其成员，以及每个团队所属的客户。",
    },
    href: "/admin/teams",
    icon: AgentIcon,
    permission: "manage_teams",
  },
  {
    id: "my-team",
    section: "accounts",
    label: { en: "My Team", zh: "我的团队" },
    description: {
      en: "Manage your team's member logins and see everything attributed to your team.",
      zh: "管理您团队的成员登录，并查看归属于您团队的所有内容。",
    },
    href: "/admin/teams/mine",
    icon: AgentIcon,
    permission: "manage_team_members",
    teamOnly: true,
    editorHidden: true,
  },
  {
    id: "registrations",
    section: "accounts",
    label: { en: "Registration Management", zh: "注册管理" },
    description: {
      en: "Review, generate, and manage one-time registration links and registrations.",
      zh: "审核、生成和管理一次性注册链接与注册。",
    },
    href: "/admin/registrations",
    icon: RegistrationIcon,
    children: [
      {
        label: { en: "Registration Forms", zh: "注册表单" },
        href: "/admin/registrations",
        icon: RegistrationIcon,
        permission: "manage_registration_forms",
      },
      {
        label: { en: "Form Templates", zh: "表单模板" },
        href: "/admin/registrations/templates",
        icon: TemplateIcon,
        permission: "manage_form_templates",
      },
    ],
  },

  // Insights
  {
    id: "reports",
    section: "insights",
    label: { en: "Reports & Analytics", zh: "报告与分析" },
    description: {
      en: "View detailed reports, analytics, and insights across all customers and stores.",
      zh: "查看详细报告、分析和所有客户和店铺的洞察。",
    },
    href: "/admin/reports",
    icon: ReportsIcon,
    permission: "view_reports",
  },
  {
    id: "lists",
    section: "insights",
    label: { en: "Quick Lists", zh: "快速列表" },
    description: {
      en: "Flat tables for checking things at a glance across every account, such as each store and HQ with its logins.",
      zh: "一目了然地查看所有账户的平铺表格，例如每家店铺和总部及其登录信息。",
    },
    href: "/admin/lists",
    icon: ListsIcon,
    // The logins view shows plain-text passwords, so it has the same bar as
    // store logins: Store Management permission, administrators only (the API
    // enforces both)
    permission: "manage_businesses",
    internalOnly: true,
    editorHidden: true,
  },

  // Website
  {
    id: "blog",
    section: "website",
    label: { en: "Blog", zh: "博客" },
    description: {
      en: "Write and publish articles and case studies on the VendPOS website.",
      zh: "撰写并发布 VendPOS 官网的文章和客户案例。",
    },
    href: "/admin/blog",
    icon: BlogIcon,
    permission: "manage_blog",
    superAdminOnly: true,
    internalOnly: true,
  },

  // AI
  {
    id: "ai",
    section: "ai",
    label: { en: "AI Management", zh: "AI 管理" },
    description: {
      en: "Set up the AI assistant once and switch it on for each module, starting with the website chat.",
      zh: "统一设置 AI 助手，并按模块开启，首先是官网聊天。",
    },
    href: "/admin/ai",
    icon: AiIcon,
    // Super admins have it; admins only when granted. Administrators only
    // (the API enforces both).
    permission: "manage_ai",
    internalOnly: true,
  },

  // System
  {
    id: "admins",
    section: "system",
    label: { en: "Admin Management", zh: "管理员管理" },
    description: {
      en: "Manage system administrator accounts and permissions.",
      zh: "管理系统管理员账户和权限。",
    },
    href: "/admin/admins",
    icon: AdminIcon,
    permission: "manage_admins",
    superAdminOnly: true,
  },
  {
    id: "settings",
    section: "system",
    label: { en: "System Settings", zh: "系统设置" },
    description: {
      en: "Configure system settings, user permissions, and application preferences.",
      zh: "配置系统设置、用户权限和应用程序偏好。",
    },
    href: "/admin/settings",
    icon: SettingsIcon,
    permission: "manage_system_settings",
  },
];

type ProfileLike = Pick<AdminProfile, "role" | "permissions" | "scope_level"> | null | undefined;

/** Permissions a module controls, with display names for the permission editor. */
export const getModulePermissions = (module: AdminModule): { id: string; label: LocalizedText }[] =>
  module.children
    ? module.children.map(child => ({ id: child.permission, label: child.label }))
    : module.permission
      ? [{ id: module.permission, label: module.label }]
      : [];

/** Modules the admin permission editor offers toggles for. */
export const EDITOR_MODULES: AdminModule[] = ADMIN_MODULES.filter(m => !m.superAdminOnly && !m.editorHidden);

// Deduplicated: a module can share another module's permission (HQ rides on Store Management's)
export const ALL_PERMISSION_IDS: string[] = [...new Set(ADMIN_MODULES.flatMap(m => getModulePermissions(m).map(p => p.id)))];

export const canAccessModule = (profile: ProfileLike, module: AdminModule): boolean => {
  if (module.teamOnly && canSeeAllTeams(profile)) return false;
  if (module.internalOnly && !canSeeAllTeams(profile)) return false;
  if (module.viewPermission && hasPermission(profile, module.viewPermission)) return true;
  return getModulePermissions(module).some(p => hasPermission(profile, p.id));
};
