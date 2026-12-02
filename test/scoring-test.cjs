// Part-match scoring: 25 real-style listings across makes, models, years and look-alike models.
// Usage: node test/scoring-test.cjs public/index.html
const fs = require("fs"), vm = require("vm");
const html = fs.readFileSync(process.argv[2], "utf8");
const src = html.match(/<script>([\s\S]*)<\/script>/)[1];
const grab = name => { const i = src.indexOf(name); if (i < 0) throw new Error("no " + name); return i; };
// pull just the helper block: from "const words =" through confidenceOf
const start = grab("const STOPWORDS = new Set"), end = src.indexOf("const LEVEL_LABEL", start);
let code = src.slice(start, end);
const ctx = {};
// dependencies defined elsewhere
const extra = ["STOPWORDS", "partWordsOf"].map(n => { const i = src.indexOf(n.startsWith("STOP") ? "const STOPWORDS" : "function partWordsOf"); return src.slice(i, src.indexOf("\n", src.indexOf(n.startsWith("STOP") ? ";" : "\n}", i) + 1)); });
vm.createContext(ctx);
vm.runInContext(code + String.fromCharCode(10) + "this.confidenceOf = confidenceOf;", ctx);
const T = [
  // [listing, query, vehicle, rank, expected level]
  ["2007 BMW F 650 GS (LATE TYPE PLATES 650CC) SRK ARAMID FIBER SPORTBIKE RACING CLUTCH KIT", "2023 BMW R 1250 GS clutch plates", "2023 BMW R 1250 GS", 0, "low"],
  ["Clutch Kit for BMW R1200GS R1250GS 2013-2024 friction plates", "2023 BMW R 1250 GS clutch plates", "2023 BMW R 1250 GS", 0, "high"],
  ["BMW GS clutch plates set", "2023 BMW R 1250 GS clutch plates", "2023 BMW R 1250 GS", 0, "medium"],
  ["Front Brake Pads (For: 2020 Can-Am Outlander 650)", "2020 Can-Am Outlander 650 front brake pads", "2020 Can-Am Outlander 650", 0, "high"],
  ["Kawasaki Brute Force 750 rear shock", "2015 Kawasaki KLR650 rear shock", "2015 Kawasaki KLR650", 0, "low"],
  ["Oil filter Harley Sportster 883 1200 2004-2021", "2012 Harley-Davidson Sportster 883 oil filter", "2012 Harley-Davidson Sportster 883", 0, "high"],
  ["EK 520 chain 120 links", "2018 Suzuki V-Strom 650 chain", "2018 Suzuki V-Strom 650", 0, "medium"],
  ["DID 520 VX3 chain for Suzuki DL650 V-Strom 2004-2023", "2018 Suzuki V-Strom 650 chain", "2018 Suzuki V-Strom 650", 0, "high"],
  // years
  ["Air Filter Yamaha YZ250F 2014-2018", "2010 Yamaha YZ250F air filter", "2010 Yamaha YZ250F", 0, "low"],
  ["Air Filter Yamaha YZ250F 2014-2018", "2016 Yamaha YZ250F air filter", "2016 Yamaha YZ250F", 0, "high"],
  ["Air Filter for Yamaha YZ250F 2019 2020 2021 2022", "2021 Yamaha YZ250F air filter", "2021 Yamaha YZ250F", 0, "high"],
  ["Air Filter for Yamaha YZ250F 2019 2020 2021 2022", "2017 Yamaha YZ250F air filter", "2017 Yamaha YZ250F", 0, "low"],
  ["Sportster Oil Filter 1986-2003", "2004 Harley-Davidson Sportster 883 oil filter", "2004 Harley-Davidson Sportster 883", 0, "low"],
  ["Piston Kit Honda CRF450R 2009-2012", "2017 Honda CRF450R piston kit", "2017 Honda CRF450R", 0, "low"],
  ["Piston Kit Honda CRF450R 2017-2018", "2017 Honda CRF450R piston kit", "2017 Honda CRF450R", 0, "high"],
  ["Fits 2012-2019 KTM 690 Duke Clutch Lever", "2016 KTM 690 Duke clutch lever", "2016 KTM 690 Duke", 0, "high"],
  // look-alike models
  ["Air Filter Yamaha YZ250FX 2015-2020", "2017 Yamaha YZ250F air filter", "2017 Yamaha YZ250F", 0, "low"],
  ["Rear brake pads Honda CRF450RX 2017-2020", "2018 Honda CRF450R rear brake pads", "2018 Honda CRF450R", 0, "low"],
  ["Rear brake pads Honda CRF450R CRF450RX 2017-2020", "2018 Honda CRF450R rear brake pads", "2018 Honda CRF450R", 0, "high"],
  ["Air filter Yamaha YZ 250F 2014-2018", "2016 Yamaha YZ250F air filter", "2016 Yamaha YZ250F", 0, "high"],
  ["Battery for Honda CRF250L 2013-2020", "2016 Honda CRF250R battery", "2016 Honda CRF250R", 0, "low"],
  ["Spark Plug Kawasaki KX250F 2011-2016", "2014 Yamaha YZ250F spark plug", "2014 Yamaha YZ250F", 0, "low"],
  ["Spark Plug for 2014-2016 Kawasaki KX250F Honda CRF250R Yamaha YZ250F", "2014 Yamaha YZ250F spark plug", "2014 Yamaha YZ250F", 0, "high"],
  ["Harley Davidson Sportster 1200 Custom fork seals 2004-2020", "2010 Harley-Davidson Sportster 883 fork seals", "2010 Harley-Davidson Sportster 883", 0, "low"],
  ["New Genuine Honda Air Filter Cleaner Element Rancher Fourtrax 350 400 TRX #K136 (For: More than one vehicle)", "2019 Honda FourTrax Rancher 420 air filter element", "2019 Honda FourTrax Rancher 420", 0, "low"],
  ["Air Filter Honda TRX420 Rancher 420 2007-2024 (For: 2019 Honda FourTrax Rancher)", "2019 Honda FourTrax Rancher 420 air filter", "2019 Honda FourTrax Rancher 420", 0, "high"],
  ["4 Oil Filters fits Honda TRX420FE/FPE TRX420FM/FPM Rancher 420 (For: 2019 Honda)", "2019 Honda FourTrax Rancher 420 oil filter", "2019 Honda FourTrax Rancher 420", 0, "medium"],
  ["Honda OEM Oil Change Kit for 2016-2023 Honda Pioneer 1000 with 10W-40 Oil", "2019 Honda FourTrax Rancher 420 engine oil 10W-40", "2019 Honda FourTrax Rancher 420", 0, "low"],
  ["Honda 15412-MGS-D21 Genuine OEM Oil Filter Element 2012-2019 Pioneer 1000 1000-5 Tallon", "2019 Honda FourTrax Rancher 420 oil filter", "2019 Honda FourTrax Rancher 420", 0, "low"],
  ["Oil Filter for Honda TRX420 Rancher 420 2007-2024", "2019 Honda FourTrax Rancher 420 oil filter", "2019 Honda FourTrax Rancher 420", 0, "high"],
  ["Ninja 400 chain and sprocket kit 2018-2023", "2019 Kawasaki Ninja 650 chain and sprocket kit", "2019 Kawasaki Ninja 650", 0, "low"],
];

let bad = 0;
for (const [n, q, v, r, want] of T) { const o = ctx.confidenceOf(n, q, v, r); const ok = o.level === want; if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", o.level, o.conf, "|", n.slice(0, 60), "|", o.reasons.join(" · ")); }
console.log(bad ? `${bad} SCORING CASES FAILED` : `ALL ${T.length} SCORING CASES PASSED`);
process.exit(bad ? 1 : 0);
