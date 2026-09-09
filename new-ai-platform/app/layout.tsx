import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: '新AI平台 · 市场分析工作台',
  description: '多市场数据分析、规则监测、历史回放与证据报告的本地演示平台。',
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
