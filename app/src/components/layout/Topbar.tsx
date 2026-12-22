import { List, SignOut } from "@phosphor-icons/react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { roleLabels, useSession } from "../../lib/session";
import { Modal } from "../ui/Modal";

export function Topbar({
  title,
  onMenuClick,
}: {
  title: string;
  onMenuClick: () => void;
}) {
  const { currentUser, logout } = useSession();
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  if (!currentUser) return null;

  const confirmLogout = async () => {
    setLoggingOut(true);
    await logout();
  };

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-surface/90 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3">
          <button
            onClick={onMenuClick}
            className="rounded-lg p-1.5 text-ink-soft hover:bg-surface-alt lg:hidden"
            aria-label="Mở menu"
          >
            <List size={20} />
          </button>
          <h1 className="font-serif text-xl text-ink">{title}</h1>
        </div>

        <div className="flex items-center gap-2 border-l border-border pl-3">
          <Link
            to="/account"
            title="Tài khoản & thông báo"
            className="flex items-center gap-2 rounded-lg p-0.5 pr-1.5 hover:bg-surface-alt"
          >
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-alt text-xs font-medium text-ink-soft">
            {currentUser.name
              .split(" ")
              .slice(-2)
              .map((s) => s[0])
              .join("")}
          </div>
          <div className="hidden leading-tight sm:block">
            <p className="text-sm text-ink-soft">{currentUser.name}</p>
            <p className="text-[11px] text-muted">{roleLabels[currentUser.role]}</p>
          </div>
          </Link>
          <button
            onClick={() => setConfirmingLogout(true)}
            className="ml-1 rounded-lg p-1.5 text-muted hover:bg-surface-alt hover:text-ink-soft"
            aria-label="Đăng xuất"
          >
            <SignOut size={18} />
          </button>
        </div>
      </header>

      {/* Đặt ngoài <header>: backdrop-blur của header sẽ giữ popup "fixed" lại bên trong nó. */}
      {confirmingLogout && (
        <Modal title="Đăng xuất?" onClose={() => !loggingOut && setConfirmingLogout(false)}>
          <p className="text-sm text-ink-soft">Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              onClick={() => setConfirmingLogout(false)}
              disabled={loggingOut}
              className="rounded-lg border border-border px-4 py-2 text-sm text-ink-soft hover:bg-surface-alt disabled:opacity-50"
            >
              Huỷ
            </button>
            <button
              autoFocus
              onClick={confirmLogout}
              disabled={loggingOut}
              className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white active:scale-[0.98] disabled:opacity-50"
            >
              {loggingOut ? "Đang đăng xuất..." : "Đăng xuất"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
