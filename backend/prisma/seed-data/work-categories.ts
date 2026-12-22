/**
 * The clinic's price list (work categories), transcribed from the owner's sheet. Prices in USD.
 * Where the sheet gives a range, `price` is its lower bound — the real amount is set per work
 * (`Work.total`), and the range stays in the comment.
 */
export const SEED_WORK_CATEGORIES: ReadonlyArray<{ name: string; price: number }> = [
  { name: 'قلع ضرس عادي', price: 25 },
  { name: 'قلع ضرس عقل غير جراحي', price: 40 },
  { name: 'قلع ضرس عقل جراحي حسب الحالة', price: 60 }, // 60–100
  { name: 'قلع جذور', price: 30 },
  { name: 'قلع ضرس جراحي', price: 35 },
  { name: 'قلع ضرس مؤقت', price: 30 },
  { name: 'رصة بيضاء comp', price: 30 },
  { name: 'تنظيف اسنان / الجلسة الواحدة كامل الفكين', price: 25 },
  { name: 'علاج عصب عادي (سن أمامي) + X-Ray', price: 40 },
  { name: 'علاج عصب عادي (سن خلفي) + X-Ray', price: 50 },
  { name: 'علاج عصب مع خراج (أمامي) + X-Ray', price: 45 },
  { name: 'علاج عصب مع خراج (خلفي) + X-Ray', price: 55 },
  { name: 'تلبيس ضرس سيراميك', price: 80 },
  { name: 'وتد معدني Abm post', price: 30 },
  { name: 'تلبيس زيركون *1', price: 130 },
  { name: 'تلبيس سن مؤقت (سن واحد)', price: 10 },
  { name: 'بتر عصب جزئي (اطفال)', price: 15 },
  { name: 'بتر عصب كامل (اطفال) مع رصة', price: 25 },
  { name: 'رصة بيضاء comp (اطفال)', price: 20 },
  { name: 'حماية لأضراس الأطفال', price: 10 },
  { name: 'تلزيق سن واحد', price: 2 },
  { name: 'تبييض بالعيادة لايزر', price: 125 },
  { name: 'تبييض أسنان (Goutiere)', price: 80 },
  { name: 'وجبة أسنان كاملة اكريل (علوي / سفلي)', price: 250 },
  { name: 'وجبة اسنان كلية اكريل', price: 250 }, // 250–300
  { name: 'وجبة اسنان جزئية معدن', price: 350 },
  { name: 'تطبيق فلورايد كامل الفم الأطفال', price: 20 },
  { name: 'عضة', price: 30 },
  { name: 'قشرة كمبوزيت للسن الواحد HOLLYWOOD SMILE', price: 20 },
  { name: 'قشرة سيراميك للسن الواحد HOLLYWOOD SMILE', price: 170 },
  { name: 'زرع اسنان (خلفي - أمامي)', price: 450 },
  { name: 'تقويم', price: 900 },
]
