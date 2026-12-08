import { ArrowRight, Check, Copy, Database, Lock, Mail } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { storageService } from '../services/storageService';

const SCHEMA_SQL_SNIPPET = `-- 完整建表 SQL 已儲存於專案 /supabase/schema.sql
-- 包含 accounts, transactions, schedules, inbox_tasks, stocks, stock_prices, reflections
-- 並已全面啟用 Row Level Security (auth.uid() = user_id)`;

interface AuthGateProps {
  isCloudConfigured: boolean;
  onEnterLocalDemo: () => void;
  onAuthSuccess: () => void;
}

export function AuthGate({
  isCloudConfigured,
  onEnterLocalDemo,
  onAuthSuccess,
}: AuthGateProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedHint, setCopiedHint] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('請輸入 Email 與密碼');
      return;
    }

    setLoading(true);
    try {
      await storageService.signInWithEmail(trimmedEmail, password);
      onAuthSuccess();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : '驗證失敗，請確認帳號密碼';
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(SCHEMA_SQL_SNIPPET);
      setCopiedHint(true);
      setTimeout(() => setCopiedHint(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="pb-6 border-b border-slate-200 dark:border-zinc-800">
          <div className="text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            True North
          </div>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-zinc-400">
            透過 Supabase Auth 登入個人帳號，跨裝置加密同步時間軸、記帳、股票與每日省思。
          </p>
        </div>

        {isCloudConfigured ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
              帳號登入
            </div>

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                電子郵件（Email）
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1"
              >
                密碼（至少 6 碼）
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              {loading ? '驗證中...' : '登入 True North 雲端空間'}
            </button>

            <div className="pt-3 border-t border-slate-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={onEnterLocalDemo}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
              >
                <span>進入本機展示</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-zinc-100">
                <Database className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>尚未偵測到 Supabase 連線環境變數</span>
              </div>
              <p>
                請於環境變數設定{' '}
                <span className="font-mono font-medium">VITE_SUPABASE_URL</span>{' '}
                與{' '}
                <span className="font-mono font-medium">VITE_SUPABASE_ANON_KEY</span>
                ，並在 Supabase SQL Editor 執行{' '}
                <span className="font-mono font-medium">supabase/schema.sql</span>{' '}
                後即可啟用個人帳號登入與雲端永久同步。
              </p>
              <button
                type="button"
                onClick={handleCopyPath}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                {copiedHint ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    已複製說明
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    複製 SQL 檔案路徑說明
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onEnterLocalDemo}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
            >
              <span>進入本機展示</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
