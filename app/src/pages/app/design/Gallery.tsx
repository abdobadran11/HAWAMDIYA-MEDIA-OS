import { Bell, CheckCircle2 } from 'lucide-react';
import { LOGO_ASSETS, type Identity } from '@/core/design';
import { Badge, Button, Input, Stat } from '@/ui/kit';

/** The component inventory rendered with the REAL classes (btn, glass, badge, input, tbl). Used in the Design System, Design Lab and Brand Studio. */
export function Gallery() {
  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap gap-2" aria-label="أزرار">
        <Button>إجراء أساسي</Button><Button variant="ghost">إجراء ثانوي</Button><Button variant="red">إجراء حرج</Button><Button disabled>معطّل</Button>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="شارات"><Badge tone="gold">ذهبي</Badge><Badge tone="green">معتمد</Badge><Badge tone="amber">قيد المراجعة</Badge><Badge tone="red">مرفوض</Badge><Badge tone="blue">قيد التنفيذ</Badge><Badge>مسودة</Badge></div>
      <div className="grid grid-cols-2 gap-3"><Stat label="مهام مفتوحة" value="12" hint="مثال" /><Stat label="بانتظار الاعتماد" value="3" tone="red" hint="مثال" /></div>
      <div className="glass p-3">
        <h3 className="card-title gold-text">بطاقة وعنوان</h3>
        <p className="text-sm text-muted mt-1">نص ثانوي داخل بطاقة، <span className="link">ورابط</span> للتمييز.</p>
        <div className="mt-3 grid sm:grid-cols-2 gap-3">
          <div><label className="label" htmlFor="gal-in">حقل إدخال</label><Input id="gal-in" placeholder="اكتب هنا" readOnly /></div>
          <table className="tbl"><thead><tr><th>العمود</th><th>الحالة</th></tr></thead><tbody><tr><td>صف 1</td><td><Badge tone="green">تم</Badge></td></tr><tr><td>صف 2</td><td><Badge tone="amber">قيد</Badge></td></tr></tbody></table>
        </div>
      </div>
      <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={16} className="text-gold" /> أيقونة بلون الهوية <Bell size={16} className="text-gold-300" /></p>
    </div>
  );
}

/** A header strip and a login card built from an identity, to show names/tagline/login texts and the logo. */
export function IdentityPreview({ identity }: { identity: Identity }) {
  const logo = (LOGO_ASSETS.find((l) => l.id === identity.logo) ?? LOGO_ASSETS[0]).path;
  return (
    <div>
      <div className="glass !rounded-none border-x-0 border-t-0 px-4 h-14 flex items-center gap-2">
        <img src={logo} alt="" width={36} height={36} className="rounded-full ring-2 ring-gold/60 object-cover" />
        <span className="font-black leading-tight text-sm">{identity.orgName}<br /><span className="text-gold-300 text-xs font-semibold">{identity.unitName}</span></span>
      </div>
      <div className="p-4"><div className="glass p-4 max-w-sm">
        <h3 className="text-xl font-black gold-text">{identity.loginHeadline}</h3>
        {identity.loginSubtitle && <p className="text-sm text-muted mt-1">{identity.loginSubtitle}</p>}
        <div className="mt-3 space-y-2"><div className="input text-muted">البريد الإلكتروني</div><div className="input text-muted">كلمة المرور</div><div className="btn btn-gold w-full">دخول</div></div>
        <p className="text-xs text-muted mt-3">{identity.tagline}</p>
      </div></div>
    </div>
  );
}
