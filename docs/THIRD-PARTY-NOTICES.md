# إشعارات الجهات الخارجية (Third-Party Notices)

> مولَّد آليًا بـ`app/scripts/gen-third-party.mjs` من `package-lock.json`. لا تُحذف إشعارات حقوق النشر أدناه. لا يُعدّ هذا الملف رأيًا قانونيًا.

## مكتبات الإنتاج (تدخل في حزمة المتصفح)
| المكتبة | الإصدار | الترخيص | حقوق النشر (من ملف الترخيص) |
|---|---|---|---|
| @fullcalendar/core | 6.1.22 | MIT | Copyright (c) 2021 Adam Shaw |
| @fullcalendar/daygrid | 6.1.22 | MIT | Copyright (c) 2021 Adam Shaw |
| @fullcalendar/interaction | 6.1.22 | MIT | Copyright (c) 2021 Adam Shaw |
| @fullcalendar/list | 6.1.22 | MIT | Copyright (c) 2021 Adam Shaw |
| @fullcalendar/react | 6.1.22 | MIT | Copyright (c) 2022 Adam Shaw |
| @fullcalendar/timegrid | 6.1.22 | MIT | Copyright (c) 2021 Adam Shaw |
| @kurkle/color | 0.6.6 | MIT | Copyright (c) 2018-2024 Jukka Kurkela |
| @supabase/auth-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @supabase/functions-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @supabase/phoenix | 0.4.5 | MIT | Copyright (c) 2014 Chris McCord |
| @supabase/postgrest-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @supabase/realtime-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @supabase/storage-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @supabase/supabase-js | 2.120.1 | MIT | Copyright (c) 2020 Supabase |
| @types/trusted-types | 2.0.7 | MIT | Copyright (c) Microsoft Corporation. |
| chart.js | 4.6.3 | MIT | Copyright (c) 2014-2024 Chart.js Contributors |
| cookie | 1.1.1 | MIT | Copyright (c) 2012-2014 Roman Shtylman <shtylman@gmail.com> |
| gsap | 3.15.1 | Standard 'no charge' license: https://gsap.com/standard-license. |  |
| iceberg-js | 0.8.1 | MIT | Copyright (c) 2025 Supabase |
| lucide-react | 1.93.0 | ISC | Copyright (c) 2026 Lucide Icons and Contributors |
| preact | 10.12.1 | MIT | Copyright (c) 2015-present Jason Miller |
| react | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| react-chartjs-2 | 6.0.0 | MIT | Copyright 2020 Jeremy Ayerst |
| react-dom | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| react-router | 7.18.8 | MIT | Copyright (c) React Training LLC 2015-2019 |
| react-router-dom | 7.18.8 | MIT | Copyright (c) React Training LLC 2015-2019 |
| scheduler | 0.28.0 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. |
| set-cookie-parser | 2.7.3 | MIT | Copyright (c) 2015 Nathan Friedly <nathan@nfriedly.com> (http://nfriedly.com/) |
| three | 0.180.0 | MIT | Copyright © 2010-2025 three.js authors |
| tslib | 2.8.1 | 0BSD | Copyright (c) Microsoft Corporation. |
| workbox-core | 7.4.1 | MIT | Copyright 2018 Google LLC |
| workbox-window | 7.4.1 | MIT | Copyright 2018 Google LLC |
| zod | 4.6.7 | MIT | Copyright (c) 2025 Colin McDonnell |

الإجمالي: 33 حزمة. غير المتساهلة/تحتاج انتباهًا: gsap (Standard 'no charge' license: https://gsap.com/standard-license.).

## أصول وخطوط ليست مكتبات npm
| الأصل | المصدر | الترخيص/الوضع | ملاحظة |
|---|---|---|---|
| خط Cairo | Google Fonts (يُحمَّل وقت التشغيل من fonts.googleapis.com) | SIL Open Font License 1.1 | يلزم الاحتفاظ بإشعار الترخيص. التحميل من طرف ثالث يكشف عنوان IP للزائر لـGoogle؛ يُوصى بالاستضافة الذاتية (انظر docs/LICENSING-OPTIONS.md) |
| أيقونات lucide-react | npm | ISC (+ MIT لأجزاء Feather) | داخل الحزمة |
| شعار الحزب وغلافه (assets/brand) | الجهة المستفيدة | **ملك الجهة المستفيدة**، ليست مفتوحة الترخيص | لا تُنسب للمطوّر ولا تُرخَّص مع الكود |
| فيديو المقدمة القديم (`intro.mp4`) | من النسخة V1 | حقوقه **غير مؤكدة** | أُزيل من التطبيق في الدفعة 21 وحلّت محله افتتاحيات Three.js من إنتاجنا؛ يبقى في `reference/v1` فقط |
| GSAP | npm | "Standard no-charge license" (ليس OSI) | الاستخدام مجاني بما فيه التجاري، مع قيود (كبناء أدوات منافسة لـGSAP). يلزم مراجعتها قبل أي ترخيص نهائي للكود |

## أدوات البناء والاختبار (لا تُوزَّع داخل الحزمة)
React plugin وVite وTypeScript وTailwind وVitest وPlaywright وaxe-core وPGlite وغيرها: تراخيصها متساهلة في الغالب، وتُراجع عبر `npm ls`/SBOM. لا تُنشر ضمن المخرجات سوى ما يُجمَّع في الحزمة.
