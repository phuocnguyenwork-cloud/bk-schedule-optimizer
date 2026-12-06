#!/usr/bin/env python3
"""
Tạo bookmarklet + trang hướng dẫn cài đặt.

    python build.py --tool-url https://tool-cua-ban.com/index.html [--out .]
    python build.py --no-tool [--out .]      (tool mở bằng file://, không có máy chủ: chỉ tải file JSON)

Kết quả (mặc định trong dist/, chạy từ thư mục gốc của tool với --out . để đặt install.html ngay đó):
    bookmarklet.txt   chuỗi  javascript:...  (để tự tạo bookmark thủ công)
    install.html      trang cho người dùng kéo nút vào thanh dấu trang
"""
import argparse, html, pathlib, re, sys
from urllib.parse import quote, urlparse

HERE = pathlib.Path(__file__).parent


def minify(js):
    js = re.sub(r"^[ \t]*/\*.*?\*/", "", js, flags=re.S | re.M)       # chỉ bỏ chú thích khối nằm ĐẦU DÒNG
    lines = [l.strip() for l in js.splitlines()]
    js = " ".join(l for l in lines if l)                              # gộp thành 1 dòng (mọi lệnh đã có dấu ;)
    return re.sub(r"[^\x00-\x7f]", lambda m: "\\u%04x" % ord(m.group()), js)  # giữ ASCII: tránh lỗi mã hoá URL


def build_bookmarklet(tool_url):
    if tool_url == "":   # chế độ --no-tool: không mở tool, không nhận lệnh, chỉ tải file JSON
        src = (HERE / "mybk-bridge.src.js").read_text(encoding="utf-8").replace("__TOOL_URL__", "")
        return "javascript:" + quote(minify(src) + "void 0;", safe="!'()*~")
    u = urlparse(tool_url)
    local = u.hostname in ("localhost", "127.0.0.1")
    if not (u.scheme == "https" or (u.scheme == "http" and local)) or not u.netloc:
        sys.exit("tool-url phải là https://... (http chỉ được cho localhost)")
    if re.search(r"""['"\\\s]""", tool_url):
        sys.exit("tool-url chứa ký tự không hợp lệ")
    src = (HERE / "mybk-bridge.src.js").read_text(encoding="utf-8").replace("__TOOL_URL__", tool_url)
    code = minify(src) + "void 0;"
    return "javascript:" + quote(code, safe="!'()*~")


PAGE = """<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cài nút "Lấy lịch MyBK"</title>
<style>
 body{{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 14px}}
 a.bm{{display:inline-block;padding:10px 18px;background:#1a73e8;color:#fff;border-radius:8px;text-decoration:none;font-weight:600;cursor:grab}}
 textarea{{width:100%;height:90px;font:12px monospace}} code{{background:#eee;padding:1px 4px;border-radius:3px}}
</style></head><body>
<h1>Cài nút "Lấy lịch MyBK"</h1>
<p><b>Bước 1.</b> Hiện thanh dấu trang (Chrome/Edge/Firefox: <code>Ctrl+Shift+B</code>; Safari: Xem &rarr; Hiện thanh Yêu thích). Rồi <b>kéo nút xanh</b> này lên thanh đó:</p>
<p><a class="bm" href="{href}">Lấy lịch MyBK</a></p>
{step2}
<h3>Nút này làm gì, không làm gì</h3>
<ul>
<li>Chạy ngay trên trang MyBK, bằng phiên đăng nhập sẵn của bạn. Mật khẩu và cookie không đi đâu cả.</li>
<li>Chỉ <b>đọc</b> lịch học (tìm môn, xem nhóm lớp). Không đăng ký, không huỷ, không sửa gì.</li>
<li>{sends}</li>
</ul>
<h3>Không kéo được nút?</h3>
<p>Tạo một dấu trang mới bất kỳ, rồi dán nguyên chuỗi dưới đây vào ô <i>URL/Địa chỉ</i>:</p>
<textarea readonly onclick="this.select()">{href_text}</textarea>
<p>Trình duyệt trên điện thoại thường không hỗ trợ tốt bookmarklet, hãy dùng máy tính.</p>
</body></html>
"""


STEP2_ONLINE = ("<p><b>Bước 2.</b> Vào MyBK, đăng nhập, mở <i>Đăng ký môn học &rarr; Hiệu chỉnh môn học</i>, "
                "rồi bấm nút vừa cài. Tool sẽ tự mở ra và nhận dữ liệu. Hãy giữ tab MyBK mở trong lúc dùng tool.</p>")
STEP2_FILE = ("<p><b>Bước 2.</b> Vào MyBK, đăng nhập, mở <i>Đăng ký môn học &rarr; Hiệu chỉnh môn học</i>, rồi bấm nút vừa cài. "
              "Trong hộp nhỏ hiện ra, bấm <b>Tải file JSON</b> (đợi vài giây). "
              "<br><b>Bước 3.</b> Mở tool, ở mục <i>Lấy lịch tự động từ MyBK</i> bấm <i>Chọn tệp</i> và chọn file <code>mybk-lich-hoc.json</code> vừa tải.</p>")


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--tool-url")
    g.add_argument("--no-tool", action="store_true", help="tool mở bằng file://: chỉ dùng file JSON")
    ap.add_argument("--out", default="dist", help="thư mục xuất (mặc định: dist)")
    a = ap.parse_args()
    href = build_bookmarklet("" if a.no_tool else a.tool_url)
    out = pathlib.Path(a.out).resolve()          # tính theo thư mục đang đứng (không phải thư mục của script)
    out.mkdir(parents=True, exist_ok=True)
    (out / "bookmarklet.txt").write_text(href, encoding="utf-8")
    if a.no_tool:
        step2, sends = STEP2_FILE, "Không gửi dữ liệu đi đâu cả: chỉ lưu thành file ngay trên máy bạn."
    else:
        origin = "{0.scheme}://{0.netloc}".format(urlparse(a.tool_url))
        step2, sends = STEP2_ONLINE, "Chỉ gửi dữ liệu về <code>%s</code>." % html.escape(origin)
    (out / "install.html").write_text(
        PAGE.format(href=html.escape(href, quote=True), href_text=html.escape(href), step2=step2, sends=sends),
        encoding="utf-8")
    print("OK: %d ký tự -> %s/bookmarklet.txt, %s/install.html" % (len(href), out, out))


if __name__ == "__main__":
    main()
