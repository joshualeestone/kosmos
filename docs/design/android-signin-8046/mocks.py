#!/usr/bin/env python3
"""kosmos#8046: Android native sign-in mocks, drawn as HTML frames (Pixel 9, 412 x 915 dp) in light and dark.

Design only. Run: python3 mocks.py > mocks.html, then shoot.js photographs each frame into shots/.
Colours are the iOS Palette pairs (ios/Kosmos/AgentsView.swift), so the two apps match.
"""
import html, random

LIGHT = dict(ground="#faf9f7", card="#ffffff", ink="#14161a", ink2="#4a4f57", ink3="rgba(20,22,26,.61)",
             line="#e3e1dc", field="#ffffff", fieldline="#cfcac0", onink="#ffffff", err="#b3261e",
             dot="rgba(184,134,11,.18)", gold="#d6a62e", goldink="#231b06", blue="#2f57c4", kb="#e8e6e1")
DARK = dict(ground="#0c0d0f", card="#17191c", ink="#f5f5f4", ink2="#a9adb3", ink3="rgba(245,245,244,.49)",
            line="#2a2d31", field="#17191c", fieldline="#3a3e44", onink="#14161a", err="#ff8c82",
            dot="rgba(227,179,65,.16)", gold="#e3b341", goldink="#231b06", blue="#9ab6ff", kb="#1c1f23")

def e(s): return html.escape(s)

def dots(seed):
    r = random.Random(seed)
    return "".join(f'<i style="left:{r.randint(4,400)}px;top:{r.randint(40,880)}px;width:{s}px;height:{s}px"></i>'
                   for s in [r.choice([3, 4, 5, 6, 7]) for _ in range(34)])

def back(): return '<div class="bar"><span class="arrow" aria-label="Back">&#x2190;</span></div>'
def nobar(): return '<div class="bar"></div>'
def title(t): return f'<h1>{e(t)}</h1>'
def body(t, strong=None):
    s = e(t)
    if strong: s += f' <b>{e(strong)}</b>'
    return f'<p>{s}</p>'
def foot(t): return f'<p class="foot">{e(t)}</p>'
def field(label, value="", error=None, focused=False):
    cls = "field" + (" focus" if focused else "") + (" bad" if error else "")
    v = f'<span class="val">{e(value)}</span>' if value else ''
    lab = f'<span class="lab{" up" if value or focused else ""}">{e(label)}</span>'
    err = f'<span class="sup">{e(error)}</span>' if error else ''
    return f'<div class="{cls}">{lab}{v}</div>{err}'
def primary(t): return f'<div class="btn fill">{e(t)}</div>'
def outlined(t, extra=""): return f'<div class="btn out {extra}">{e(t)}</div>'
def row(a, b):
    left = outlined(a, "half") if a else '<div class="half"></div>'
    return f'<div class="row">{left}{outlined(b, "half")}</div>'
def boxes(digits, focus):
    out = []
    for i in range(6):
        d = digits[i] if i < len(digits) else ""
        out.append(f'<div class="box{" on" if i == focus else ""}">{e(d)}</div>')
    return f'<div class="boxes" aria-label="Six-digit code">{"".join(out)}</div>'
def waiting(t): return f'<div class="wait"><span class="sweep"><i></i><i></i><i></i></span>{e(t)}</div>'
def checkbox(t): return f'<div class="check"><span class="cb"></span><span>{t}</span></div>'
def code_big(c): return f'<div class="match" aria-label="Code {" ".join(c)}">{e(c)}</div>'
def keyboard():
    keys = "".join(f'<div class="k">{k}</div>' for k in ["1","2","3","4","5","6","7","8","9","","0","&#x232B;"])
    return f'<div class="kb">{keys}</div>'
def computers(rows):
    out = []
    for name, state, word, skip in rows:
        icon = {"allowed": '<span class="ic ok">&#x2713;</span>', "asking": '<span class="sweep small"><i></i><i></i><i></i></span>',
                "no": '<span class="ic">&#x2715;</span>'}.get(state, '<span class="ic">&#x1F5B3;</span>')
        sk = '<span class="skip">Skip</span>' if skip else ''
        out.append(f'<div class="crow">{icon}<div class="cw"><b>{e(name)}</b><span>{e(word)}</span></div>{sk}</div>')
    return f'<div class="clist">{"".join(out)}</div>'
def share_sheet():
    return ('<div class="scrim"></div><div class="sheet"><div class="grab"></div><p class="st">Share</p>'
            '<div class="sapps"><div><span></span>Gmail</div><div><span></span>Messages</div><div><span></span>Copy</div>'
            '<div><span></span>Nearby Share</div></div><p class="sm">Install Kosmos on your computer<br>installkosmos.com</p></div>')

SCREENS = [
    ("01-sign-in", "Sign in", lambda: nobar() + '<div class="mid">' + title("Sign in to Kosmos+") +
        body("Use the email address of your Kosmos+ account. We will send you a six-digit code.") +
        field("Email address", "ada@example.com", focused=True) + primary("Send code") +
        row("Use a passkey", "New to Kosmos?") + '</div>'),
    ("02-code", "Code: six boxes", lambda: back() + title("Check your email") +
        body("We sent a six-digit code to", "ada@example.com.") + boxes("482", 3) + primary("Sign in") +
        outlined("Send the code again") +
        foot("No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a Kosmos+ account.") +
        outlined("New to Kosmos?") + keyboard()),
    ("03-new-here", "New to Kosmos?", lambda: back() + '<div class="mid">' + title("New to Kosmos?") +
        body("Kosmos runs your agents on a computer, so you set it up there first. Type your email address and we will send you the steps.") +
        field("Email address", "ada@example.com") + primary("Email me the steps") + '</div>'),
    ("04-steps-sent", "Steps sent", lambda: back() + '<div class="mid">' + title("Check your email") +
        body("We sent the steps to", "ada@example.com.") +
        body("Open the email on your computer and follow it there. Then come back here and sign in.") +
        primary("Sign in") + outlined("Send again") + foot("No email yet? Check the address for a typo, and look in spam.") + '</div>'),
    ("05-second-code", "Second step: texted code", lambda: back() + title("Type the code") +
        body("Type the six-digit code we texted to ••• 0123. It is good for ten minutes.") + boxes("", 0) +
        primary("Confirm") + outlined("Use a different number") + keyboard()),
    ("06-second-setup", "Set up a second step", lambda: back() + '<div class="mid">' + title("Set up a second step") +
        body("Your account needs a second sign-in step. Set up an authenticator app now: it shows a new six-digit code every 30 seconds.") +
        primary("Set up an authenticator app") + outlined("Use text messages instead") + '</div>'),
    ("07-phone", "Your mobile number, refused", lambda: back() + '<div class="mid">' + title("Your mobile number") +
        body("Type your mobile number with its country code, like +1 214 555 1234. We text a code to it.") +
        field("Mobile number", "214 555", error="The number needs the country code, like +12145551234.") +
        primary("Text me a code") + '</div>'),
    ("08-company-terms", "Agree to the terms (company)", lambda: back() + '<div class="mid">' + title("Agree to the terms") +
        body("Your company's sign-in worked. Agree to the terms to finish signing in.") +
        checkbox('I agree to the <u>Terms of Service</u> and <u>Privacy Policy</u>.') + primary("Continue") + '</div>'),
    ("09-allow-one", "Allow this phone (one computer)", lambda: back() + '<div class="mid">' +
        title("Allow this phone on your computer") + code_big("482913") + foot("On Studio") +
        body("Your computer is asking whether to let this phone in. Allow it there if it shows this code.") +
        waiting("Waiting for your computer") + outlined("Continue to the app") + '</div>'),
    ("10-allow-two", "Allow this phone (two computers)", lambda: back() + '<div class="mid"><div class="phone-ic"></div>' +
        title("Allow this phone") + code_big("482913") +
        body("Each computer asks once. Press Allow on it if it shows this code.") +
        computers([("Studio", "allowed", "Allowed", False), ("Attic", "asking", "Press Allow on Attic.", True)]) +
        primary("Continue") + '</div>'),
    ("11-set-up-computer", "No computer yet", lambda: back() + '<div class="mid">' + title("Set up your computer") +
        body("Kosmos runs your agents on a computer. On the computer you want to reach, open Kosmos, go to Settings, then Kosmos+, choose Sign in, and use ada@example.com. If Kosmos isn't on it yet, install it there first.") +
        primary("Send the link to your computer") +
        waiting("Waiting for your computer to sign in. This screen moves on by itself.") +
        outlined("Continue to the app") + '</div>'),
    ("12-share-link", "Send the link: Android share sheet", lambda: back() + '<div class="mid">' + title("Set up your computer") +
        body("Kosmos runs your agents on a computer. On the computer you want to reach, open Kosmos, go to Settings, then Kosmos+, choose Sign in, and use ada@example.com.") +
        primary("Send the link to your computer") + '</div>' + share_sheet()),
    ("13-said-no", "Your computer said no", lambda: back() + '<div class="mid">' + title("Your computer said no") +
        body("Your computer did not let this phone in. If that was a mistake, sign in again and it will ask again.") +
        outlined("Use a different email") + '</div>'),
    ("14-unreachable", "Kosmos+ not reached", lambda: nobar() + '<div class="mid">' + title("Sign in to Kosmos+") +
        body("Use the email address of your Kosmos+ account. We will send you a six-digit code.") +
        field("Email address", "ada@example.com", error="Kosmos+ could not be reached. Try again in a minute.") +
        primary("Send code") + row("", "New to Kosmos?") + '</div>'),
]

CSS = """
*{box-sizing:border-box;margin:0}
body{background:#888;font-family:Roboto,"Google Sans","Helvetica Neue",Arial,sans-serif;padding:20px;display:flex;flex-wrap:wrap;gap:20px}
.frame{width:412px;height:915px;position:relative;overflow:hidden;background:var(--ground);color:var(--ink)}
.frame>i{position:absolute;border-radius:50%;background:var(--dot)}
.sys{height:36px;display:flex;justify-content:space-between;align-items:center;padding:0 24px;font-size:14px;font-weight:500;position:relative}
.nav{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);width:108px;height:4px;border-radius:2px;background:var(--ink3)}
.bar{height:64px;display:flex;align-items:center;padding:0 4px;position:relative}
.arrow{width:48px;height:48px;display:flex;align-items:center;justify-content:center;font-size:26px;border-radius:24px}
.content{position:relative;padding:0 24px;display:flex;flex-direction:column;gap:14px;height:779px}
.mid{display:flex;flex-direction:column;gap:14px;margin-top:auto;margin-bottom:auto}
h1{font-size:30px;line-height:38px;font-weight:600;letter-spacing:-.2px}
p{font-size:16px;line-height:24px;color:var(--ink2)} p b{color:var(--ink);font-weight:600}
.foot{font-size:13px;line-height:18px;color:var(--ink3)}
.field{height:56px;border:1px solid var(--fieldline);border-radius:8px;background:var(--field);position:relative;display:flex;align-items:center;padding:0 16px;font-size:16px}
.field.focus{border:2px solid var(--ink)} .field.bad{border:2px solid var(--err)}
.lab{position:absolute;left:16px;color:var(--ink3)} .lab.up{top:-9px;left:12px;font-size:12px;padding:0 4px;background:var(--field);color:var(--ink2)}
.field.focus .lab.up{color:var(--ink)} .field.bad .lab.up{color:var(--err)}
.val{color:var(--ink)} .sup{font-size:12px;color:var(--err);margin:-8px 16px 0}
.btn{height:48px;border-radius:24px;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:500;letter-spacing:.1px;text-align:center;padding:0 12px}
.fill{background:var(--ink);color:var(--onink)} .out{border:1px solid var(--fieldline);color:var(--ink)}
.row{display:flex;gap:12px} .half{flex:1}
.boxes{display:flex;gap:8px}
.box{flex:1;height:58px;border:1px solid var(--fieldline);border-radius:12px;background:var(--card);display:flex;align-items:center;justify-content:center;font:600 26px/1 "Roboto Mono",Menlo,monospace}
.box.on{border:2px solid var(--ink)}
.wait{display:flex;gap:10px;align-items:center;font-size:13px;color:var(--ink2)}
.sweep{display:inline-flex;gap:3px} .sweep i{width:6px;height:6px;border-radius:3px;background:var(--gold)} .sweep i:nth-child(2){opacity:.6} .sweep i:nth-child(3){opacity:.3}
.check{display:flex;gap:16px;align-items:flex-start;font-size:15px;line-height:22px;color:var(--ink)}
.cb{width:20px;height:20px;border:2px solid var(--ink2);border-radius:3px;flex:none;margin:1px 0 0 2px}
.match{font:700 34px/1 "Roboto Mono",Menlo,monospace;letter-spacing:4px;color:var(--ink)}
.phone-ic{width:22px;height:36px;border:2px solid var(--ink);border-radius:5px}
.clist{background:var(--card);border-radius:12px;padding:0 14px}
.crow{display:flex;align-items:center;gap:12px;min-height:60px;border-bottom:1px solid var(--line)} .crow:last-child{border:0}
.ic{width:32px;text-align:center;color:var(--ink2);font-size:18px} .ic.ok{color:var(--blue);font-size:20px}
.sweep.small{width:32px;justify-content:center}
.cw{display:flex;flex-direction:column;flex:1} .cw b{font-size:16px;color:var(--ink);font-weight:600} .cw span{font-size:13px;color:var(--ink2)}
.skip{min-width:48px;min-height:48px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:500;color:var(--ink)}
.kb{position:absolute;left:0;right:0;bottom:0;height:250px;background:var(--kb);display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:10px 6px 30px}
.k{background:var(--card);border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:22px;color:var(--ink)}
.k:nth-child(10){background:transparent}
.scrim{position:absolute;inset:0;background:rgba(0,0,0,.32)}
.sheet{position:absolute;left:0;right:0;bottom:0;background:var(--card);border-radius:28px 28px 0 0;padding:12px 24px 40px}
.grab{width:32px;height:4px;border-radius:2px;background:var(--ink3);margin:0 auto 14px}
.st{font-size:16px;color:var(--ink);font-weight:600;margin-bottom:10px}
.sm{font-size:13px;color:var(--ink2)}
.sapps{display:flex;justify-content:space-between;margin-bottom:16px} .sapps div{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:var(--ink)}
.sapps span{width:52px;height:52px;border-radius:26px;background:var(--line)}
.label{position:absolute;top:44px;right:12px;font-size:10px;color:var(--ink3)}
"""

def frame(slug, name, make, theme, pal):
    vars_ = ";".join(f"--{k}:{v}" for k, v in pal.items())
    return (f'<section class="frame" id="{slug}--{theme}" data-name="{e(name)}" style="{vars_}">{dots(slug)}'
            f'<div class="sys"><span>9:41</span><span>&#x25BE; &#x25AE;</span></div>'
            f'<div class="content">{make()}</div><div class="nav"></div></section>')

if __name__ == "__main__":
    frames = [frame(s, n, m, t, p) for s, n, m in SCREENS for t, p in (("light", LIGHT), ("dark", DARK))]
    print(f'<!doctype html><meta charset="utf-8"><title>kosmos#8046 Android sign-in mocks</title><style>{CSS}</style>' + "".join(frames))
