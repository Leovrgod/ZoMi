export type SettingsSectionId =
  | "general"
  | "appearance"
  | "providers"
  | "models"
  | "permissions"
  | "mcp"
  | "search"
  | "skills"
  | "usage"
  | "advanced";

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  keywords: string;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", keywords: "general local first projects threads privacy data locations database 常规 本地 项目 会话 隐私 数据 数据库" },
  { id: "appearance", label: "Appearance", keywords: "appearance theme system light dark 外观 主题 系统 浅色 深色 语言" },
  { id: "providers", label: "Providers", keywords: "providers auth api key oauth login credentials sign in 服务商 认证 密钥 凭据 登录" },
  { id: "models", label: "Models", keywords: "models catalog default provider image reasoning 模型 目录 默认 服务商 图片 思考" },
  { id: "permissions", label: "Permissions", keywords: "permissions profile read only agent full access approval 权限 配置 只读 完全访问 审批" },
  { id: "mcp", label: "MCP", keywords: "mcp servers tools stdio http connect 服务 工具 连接" },
  { id: "search", label: "Web Search", keywords: "web search brave tavily network key 网页 搜索 网络 密钥" },
  { id: "skills", label: "Skills", keywords: "skills agents.md instructions resources 技能 指令 资源" },
  { id: "usage", label: "Usage", keywords: "usage tokens context cost cache chart 用量 令牌 上下文 成本" },
  { id: "advanced", label: "Advanced", keywords: "advanced about security compaction session local data 高级 关于 安全 压缩 会话 本地数据" },
];

export function visibleSettingsSections(query: string): SettingsSection[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return SETTINGS_SECTIONS;
  return SETTINGS_SECTIONS.filter((section) => {
    return section.label.toLowerCase().includes(needle) || section.keywords.includes(needle) || section.id.includes(needle);
  });
}
