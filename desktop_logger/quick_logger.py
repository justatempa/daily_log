"""
Daily Log 桌面快捷记录小工具
- 一个输入框 + 发送按钮，置顶贴桌面
- 调用 POST /api/open/log 添加日志
- 配置保存在同目录 config.json
- 调试日志写在 debug.log（只记长度与状态，不记录日志正文）

安全约定：
- 公网地址必须使用 https；http 仅限本机调试。
- 始终使用系统信任的证书链校验，证书错误直接失败，绝不降级到「不验证」。
"""

import json
import os
import sys
import threading
import traceback
import urllib.request
import urllib.error
from datetime import datetime
from urllib.parse import urlparse

import tkinter as tk

BASE_DIR = os.path.dirname(os.path.abspath(sys.argv[0]))
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")
LOG_PATH = os.path.join(BASE_DIR, "debug.log")

# 仅用于本机调试；公网部署请在设置里填写 https 地址。
DEFAULT_CONFIG = {
    "api_url": "http://localhost:3000/api/open/log",
    "token": "",
}


def log(msg):
    try:
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}\n")
    except Exception as e:
        print(f"[quick_logger] debug log write failed: {e}", file=sys.stderr)


def load_config():
    if not os.path.exists(CONFIG_PATH):
        return dict(DEFAULT_CONFIG), None
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        return {**DEFAULT_CONFIG, **data}, None
    except Exception as e:
        log(f"load config failed: {e}")
        return dict(DEFAULT_CONFIG), f"配置文件损坏，已回退默认值：{e}"


def save_config(cfg):
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


class QuickLogger:
    def __init__(self, root):
        self.root = root
        self.config, self.config_error = load_config()
        self.sending = False
        log(f"started, config: url={self.config.get('api_url')}, token={'set' if self.config.get('token') else 'EMPTY'}")

        root.title("Log")
        root.geometry("420x120")
        root.attributes("-topmost", True)
        root.resizable(False, False)
        root.configure(bg="#f8fafc")
        root.overrideredirect(True)

        # 顶部条
        top = tk.Frame(root, bg="#f8fafc")
        top.pack(fill="x", padx=8, pady=(6, 0))

        title = tk.Label(top, text="Quick Log", bg="#f8fafc", fg="#64748b",
                         font=("Segoe UI", 9))
        title.pack(side="left")

        btn_settings = tk.Button(top, text="⚙", bg="#f8fafc", fg="#94a3b8",
                                 bd=0, font=("Segoe UI", 9), cursor="hand2",
                                 activeforeground="#4f46e5",
                                 command=self.open_settings)
        btn_settings.pack(side="right")

        btn_close = tk.Button(top, text="✕", bg="#f8fafc", fg="#94a3b8",
                              bd=0, font=("Segoe UI", 9), cursor="hand2",
                              activeforeground="#ef4444",
                              command=self.quit)
        btn_close.pack(side="right", padx=(4, 0))

        # 输入框
        self.entry = tk.Text(root, font=("Segoe UI", 11), wrap="word",
                             relief="solid", borderwidth=1, bg="white",
                             fg="#1e293b", insertbackground="#4f46e5",
                             highlightthickness=1, highlightcolor="#6366f1",
                             highlightbackground="#e2e8f0", height=3)
        self.entry.pack(fill="both", expand=True, padx=8, pady=4)

        # 回车发送：用 <KeyPress-Return> 并直接拦截
        self.entry.bind("<KeyPress-Return>", self.on_enter)
        self.entry.focus_set()

        # 底部
        bottom = tk.Frame(root, bg="#f8fafc")
        bottom.pack(fill="x", padx=8, pady=(0, 6))

        self.status = tk.Label(bottom, text="就绪", bg="#f8fafc", fg="#94a3b8",
                               font=("Segoe UI", 8), anchor="w")
        self.status.pack(side="left", fill="x", expand=True)

        self.btn_send = tk.Button(bottom, text="发送", bg="#6366f1", fg="white",
                                  font=("Segoe UI", 9, "bold"), relief="flat",
                                  cursor="hand2", padx=12, pady=2,
                                  activebackground="#4f46e5",
                                  command=self.send)
        self.btn_send.pack(side="right")

        # 拖动窗口
        for w in (top, title):
            w.bind("<Button-1>", self.start_move)
            w.bind("<B1-Motion>", self.on_move)

        if self.config_error:
            self.set_status(self.config_error[:60], "#ef4444")
        elif not self.config.get("token"):
            self.root.after(200, self.open_settings)

    def start_move(self, event):
        self._gx = event.x
        self._gy = event.y

    def on_move(self, event):
        x = self.root.winfo_x() + (event.x - self._gx)
        y = self.root.winfo_y() + (event.y - self._gy)
        self.root.geometry(f"+{x}+{y}")

    def open_settings(self):
        win = tk.Toplevel(self.root)
        win.title("设置")
        win.geometry("420x220")
        win.attributes("-topmost", True)
        win.resizable(False, False)
        win.grab_set()

        tk.Label(win, text="API 地址", font=("Segoe UI", 9)).pack(anchor="w", padx=16, pady=(16, 2))
        e_url = tk.Entry(win, font=("Segoe UI", 10), width=48)
        e_url.pack(padx=16, fill="x")
        e_url.insert(0, self.config.get("api_url", ""))

        tk.Label(win, text="Token (secretKey)", font=("Segoe UI", 9)).pack(anchor="w", padx=16, pady=(10, 2))
        e_token = tk.Entry(win, font=("Segoe UI", 10), width=48)
        e_token.pack(padx=16, fill="x")
        e_token.insert(0, self.config.get("token", ""))

        def save():
            url = e_url.get().strip()
            parsed = urlparse(url)
            host = (parsed.hostname or "").lower()
            if parsed.scheme not in ("http", "https") or not host:
                self.set_status("API 地址必须以 http(s):// 开头", "#ef4444")
                return
            if parsed.scheme == "http" and host not in ("localhost", "127.0.0.1", "::1"):
                self.set_status("公网地址必须使用 https，避免明文传输 token", "#ef4444")
                return
            self.config["api_url"] = url
            self.config["token"] = e_token.get().strip()
            save_config(self.config)
            log(f"settings saved: url={url}, token={'set' if self.config['token'] else 'EMPTY'}")
            self.set_status("已保存", "#22c55e")
            win.destroy()
            self.entry.focus_set()

        tk.Button(win, text="保存", bg="#6366f1", fg="white", relief="flat",
                  font=("Segoe UI", 9, "bold"), padx=16, pady=4,
                  command=save).pack(pady=16)
        e_url.focus_set()

    def on_enter(self, event):
        # 有 Shift 键按住时允许换行
        if event.state & 0x0001:
            return
        log("enter pressed")
        self.send()
        return "break"

    def set_status(self, text, color="#94a3b8"):
        self.status.config(text=text, fg=color)

    def set_busy(self, text):
        self.btn_send.config(text=text, bg="#94a3b8", state="disabled")

    def set_idle(self):
        self.btn_send.config(text="发送", bg="#6366f1", state="normal")

    def send(self):
        if self.sending:
            return
        text = self.entry.get("1.0", "end").strip()
        log(f"send called, length={len(text)}")
        if not text:
            self.set_status("内容为空", "#f59e0b")
            return
        if not self.config.get("token"):
            self.set_status("请先配置 Token (⚙)", "#ef4444")
            log("no token configured")
            self.open_settings()
            return
        if not self.config.get("api_url"):
            self.set_status("请先配置 API 地址 (⚙)", "#ef4444")
            return

        api_url = self.config["api_url"]
        parsed = urlparse(api_url)
        host = (parsed.hostname or "").lower()
        if parsed.scheme == "http" and host not in ("localhost", "127.0.0.1", "::1"):
            self.set_status("公网地址必须使用 https (⚙)", "#ef4444")
            return

        self.sending = True
        self.set_busy("...")
        self.set_status("发送中...", "#64748b")

        threading.Thread(target=self._do_send, args=(text,), daemon=True).start()

    def _do_send(self, text):
        # 发 UTC 毫秒时间戳，避免时区歧义（服务端 new Date(number) 无歧义）
        now_ms = int(datetime.now().timestamp() * 1000)
        body = json.dumps({
            "content": text,
            "date": now_ms,
        }).encode("utf-8")
        log(f"POST {self.config['api_url']}, date_ms={now_ms}, body_bytes={len(body)}")

        req = urllib.request.Request(
            self.config["api_url"],
            data=body,
            headers={
                "Authorization": f"Bearer {self.config['token']}",
                "Content-Type": "application/json",
            },
            method="POST",
        )

        # 始终使用系统信任的证书链。证书校验失败直接报错，绝不降级到不验证重试，
        # 否则中间人可窃取 Bearer token 与日志正文。
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                log(f"response: {resp.status}, bytes={len(raw)}")
                if resp.status in (200, 201):
                    self.root.after(0, self._on_success)
                    return
                self.root.after(0, self._on_fail, f"HTTP {resp.status}: {raw[:100]}")
        except urllib.error.HTTPError as e:
            try:
                raw = e.read().decode("utf-8", errors="replace")
            except Exception:
                raw = ""
            log(f"HTTPError {e.code}")
            self.root.after(0, self._on_fail, f"HTTP {e.code}: {raw[:100]}")
        except urllib.error.URLError as e:
            reason = str(e.reason)
            log(f"URLError: {reason}")
            self.root.after(0, self._on_fail, f"连接/证书校验失败: {reason}")
        except Exception as e:
            log(f"unexpected: {traceback.format_exc()}")
            self.root.after(0, self._on_fail, str(e)[:100])

    def _on_success(self):
        self.sending = False
        self.entry.delete("1.0", "end")
        self.set_idle()
        self.set_status("已发送 ✓", "#22c55e")
        self.entry.focus_set()

    def _on_fail(self, err):
        self.sending = False
        self.set_idle()
        self.btn_send.config(text="重试", bg="#ef4444")
        self.set_status(err, "#ef4444")
        log(f"send failed: {err}")

    def quit(self):
        self.root.destroy()


def main():
    root = tk.Tk()
    QuickLogger(root)
    root.mainloop()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        log(f"FATAL:\n{traceback.format_exc()}")
        raise
