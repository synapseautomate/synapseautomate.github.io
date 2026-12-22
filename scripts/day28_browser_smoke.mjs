import fs from "node:fs/promises";
import { chromium } from "playwright";

// Render the STAGED public artifact locally, not production, before deployment.
const base = process.env.SMOKE_BASE || "http://127.0.0.1:8765";
const paths = [
  "/", "/kaynaklar.html", "/surec-analizi.html",
  "/rehberler/ai-otomasyon-fiyatlari.html",
  "/cozumler/roofing-ev-hizmetleri.html",
  "/cozumler/e-ticaret-operasyon-otomasyonu.html",
  "/teklif/e-ticaret-surec-analizi.html",
  "/sektorler/e-ticaret.html",
  "/rehberler/e-ticaret-ai-otomasyon-satin-alma-rehberi.html",
  "/urunler.html",
  "/kanit/ev-hizmetleri-talep-yonlendirme-ornek-akis.html",
  "/kampanyalar/gorunmeyen-bekleme.html",
  "/teklif/ev-hizmetleri-surec-analizi.html",
  "/araclar/klinik-kayip-hasta-hesaplayici.html",
  "/araclar/eticaret-operasyon-saat-maliyet-hesaplayici.html",
  "/araclar/ai-otomasyon-hazirlik-skoru.html",
  "/404.html"
];
const sizes = [{width: 360,height: 740}, {width: 390,height: 844}];
const focusPath = "/cozumler/satis-talep-teklif-takibi.html";
const focusSizes = [320,375,390,768,1024,1440].map(width => ({width,height:width<768?844:900}));
paths.push(focusPath);
const browser = await chromium.launch({headless:true, args:["--no-sandbox"]});
const issues = [];
try {
  await fs.mkdir("/tmp/synapse-mobile-qa",{recursive:true});
  for(const path of paths) {
    for(const viewport of ((path === focusPath || path === "/") ? focusSizes : sizes)) {
      const page = await browser.newPage({viewport,deviceScaleFactor:1});
      await page.route(/https?:\/\/(?:www\.)?(?:googletagmanager\.com|google-analytics\.com|analytics\.google\.com)\//, route => route.abort());
      const url = base+path, label=path.replace(/[^a-z0-9]/gi,"_") || "home";
      try {
        const response = await page.goto(url,{waitUntil:"networkidle",timeout:25000});
        if(!response || response.status()!==200) issues.push(path+": HTTP "+(response?.status()??"none"));
        const x=await page.evaluate(()=>{
          const w=document.documentElement.clientWidth;
          const sw=Math.max(document.documentElement.scrollWidth,document.body?.scrollWidth||0);
          const imgs=[...document.images].filter(img=>img.getAttribute("src")?.startsWith("/") || img.getAttribute("src")?.startsWith("../") || img.getAttribute("src")?.startsWith("assets/"));
          return {clientWidth:w,scrollWidth:sw,brokenLocalImages:imgs.filter(i=>!i.complete || i.naturalWidth===0).map(i=>i.getAttribute("src")).slice(0,8)};
        });
        if(x.scrollWidth>x.clientWidth+3) issues.push(path+" "+viewport.width+"px: horizontal overflow "+(x.scrollWidth-x.clientWidth)+"px");
        if(x.brokenLocalImages.length) issues.push(path+" "+viewport.width+"px: image failures "+JSON.stringify(x.brokenLocalImages));
        if(path === "/araclar/klinik-kayip-hasta-hesaplayici.html") {
          const initial = await page.locator("#monthlyLoss").textContent();
          const year = await page.locator("#yearlyLoss").textContent();
          const fields = await page.evaluate(() => ({
            daily: document.querySelector("#dailyMsgs")?.value,
            delay: document.querySelector("#responseDelay")?.value,
            ticket: document.querySelector("#patientVal")?.value,
            close: document.querySelector("#closeRate")?.value
          }));
          if(!initial?.includes("1.134.000 TL") || !year?.includes("13.608.000 TL"))
            issues.push(path+": default calculation mismatch "+JSON.stringify({initial,year}));
          if(fields.daily!=="25" || fields.delay!=="0.42" || fields.ticket!=="18000" || fields.close!=="20")
            issues.push(path+": calculator default controls mismatch "+JSON.stringify(fields));
          const logo=await page.locator("header .brand img").evaluate(img=>({alt:img.alt,loaded:img.complete&&img.naturalWidth>0}));
          if(logo.alt!=="Synapse Automate" || !logo.loaded) issues.push(path+": official header logo did not load "+JSON.stringify(logo));
        }
        if(path === "/araclar/eticaret-operasyon-saat-maliyet-hesaplayici.html") {
          const initial = await page.evaluate(() => ({
            yearlyHours: document.querySelector("#yearlyHours")?.textContent?.trim(),
            workDays: document.querySelector("#workDays")?.textContent?.trim(),
            dailyHours: document.querySelector("#dailyHours")?.textContent?.trim(),
            yearlyCost: document.querySelector("#yearlyCost")?.textContent?.trim(),
            orders: document.querySelector("#dailyOrders")?.value,
            messages: document.querySelector("#dailyMsgs")?.value,
            minutes: document.querySelector("#minsPerTask")?.value,
            rate: document.querySelector("#hourlyCost")?.value,
            shareUrl: document.querySelector("#waShareBtn")?.getAttribute("data-share-url")
          }));
          if(initial.yearlyHours!=="1.050 SAAT" || initial.workDays!=="131 iş günü" || initial.dailyHours!=="3,5 saat / gün" || initial.yearlyCost!=="367.500 TL")
            issues.push(path+": default calculation mismatch "+JSON.stringify(initial));
          if(initial.orders!=="60" || initial.messages!=="45" || initial.minutes!=="2" || initial.rate!=="350")
            issues.push(path+": default inputs mismatch "+JSON.stringify(initial));
          if(!initial.shareUrl || !decodeURIComponent(initial.shareUrl).includes("1.050 saat"))
            issues.push(path+": WhatsApp summary URL missing or incorrect");
          await page.locator("#dailyOrders").evaluate(el => { el.value="100"; el.dispatchEvent(new Event("input",{bubbles:true})); });
          const changedHours=await page.locator("#yearlyHours").textContent();
          if(changedHours?.trim()!=="1.450 SAAT") issues.push(path+": slider update mismatch "+changedHours);
          await page.locator("#hourlyCost").fill("400");
          const changedCost=await page.locator("#yearlyCost").textContent();
          if(changedCost?.trim()!=="580.000 TL") issues.push(path+": hourly cost update mismatch "+changedCost);
          await page.locator("#hourlyCost").fill("");
          const invalid=await page.evaluate(() => ({
            output:document.querySelector("#yearlyCost")?.textContent?.trim(),
            ariaInvalid:document.querySelector("#hourlyCost")?.getAttribute("aria-invalid"),
            shareDisabled:document.querySelector("#waShareBtn")?.disabled,
            errorVisible:document.querySelector("#hourlyCostError")?.classList.contains("visible")
          }));
          if(invalid.output!=="—" || invalid.ariaInvalid!=="true" || !invalid.shareDisabled || !invalid.errorVisible)
            issues.push(path+": invalid hourly cost was not safely blocked "+JSON.stringify(invalid));
          const logo=await page.locator("header .brand img").evaluate(img=>({alt:img.alt,loaded:img.complete&&img.naturalWidth>0}));
          if(logo.alt!=="Synapse Automate" || !logo.loaded) issues.push(path+": official header logo did not load "+JSON.stringify(logo));
        }
        if(path === "/araclar/ai-otomasyon-hazirlik-skoru.html" && viewport.width===390) {
          const logo=await page.locator("header .brand img").evaluate(img=>({alt:img.alt,loaded:img.complete&&img.naturalWidth>0}));
          if(logo.alt!=="Synapse Automate" || !logo.loaded)
            issues.push(path+": official header logo did not load "+JSON.stringify(logo));
          if(!(await page.locator("#nextBtn").isDisabled()))
            issues.push(path+": next button must be disabled before an answer");
          if(await page.locator("#optionsWrap .opt-btn").count()!==3)
            issues.push(path+": first question must expose exactly three answer options");
          const advanceQuiz = async () => {
            const state = await page.locator("#nextBtn").evaluate(el => ({
              disabled: el.disabled,
              display: getComputedStyle(el).display,
              visibility: getComputedStyle(el).visibility
            }));
            if(state.disabled || state.display==="none" || state.visibility==="hidden") {
              issues.push(path+": next button is not available after selecting an answer "+JSON.stringify(state));
              return false;
            }
            await page.locator("#nextBtn").click({force:true});
            return true;
          };
          await page.locator("#optionsWrap .opt-btn").first().click();
          if(await page.locator("#optionsWrap .opt-btn[aria-pressed='true']").count()!==1)
            issues.push(path+": selected answer state is not exposed accessibly");
          await advanceQuiz();
          if((await page.locator("#stepText").textContent())?.trim()!=="Soru 2 / 6")
            issues.push(path+": next navigation did not advance to question 2");
          await page.locator("#prevBtn").click();
          if((await page.locator("#stepText").textContent())?.trim()!=="Soru 1 / 6" || await page.locator("#optionsWrap .opt-btn[aria-pressed='true']").count()!==1)
            issues.push(path+": previous navigation did not preserve the selected answer");
          await advanceQuiz();
          for(let i=1;i<6;i++){
            if(await page.locator("#optionsWrap .opt-btn").count()!==3)
              issues.push(path+": question "+(i+1)+" does not have three options");
            await page.locator("#optionsWrap .opt-btn").first().click();
            await advanceQuiz();
          }
          const high=await page.evaluate(()=>({
            score:document.querySelector("#scoreNum")?.textContent?.trim(),
            tier:document.querySelector("#tierBadge")?.textContent?.trim(),
            data:document.querySelector("#subData")?.textContent?.trim(),
            speed:document.querySelector("#subSpeed")?.textContent?.trim(),
            gov:document.querySelector("#subGov")?.textContent?.trim(),
            quizHidden:document.querySelector("#quizSection")?.classList.contains("hidden"),
            resultVisible:!document.querySelector("#resultSection")?.classList.contains("hidden")
          }));
          if(high.score!=="100" || high.tier!=="OTOMASYONA HAZIR" || high.data!=="%100" || high.speed!=="%100" || high.gov!=="%100" || !high.quizHidden || !high.resultVisible)
            issues.push(path+": maximum score / category / tier result mismatch "+JSON.stringify(high));
          await page.evaluate(() => {
            window.__synapseTestShareUrl = "";
            window.open = function(url) {
              window.__synapseTestShareUrl = String(url);
              return { opener: null };
            };
          });
          await page.locator("#waShareBtn").click();
          const shareUrl=await page.evaluate(() => window.__synapseTestShareUrl);
          if(!shareUrl.startsWith("https://wa.me/") || !shareUrl.includes("text=") || !decodeURIComponent(shareUrl).includes("100 / 100"))
            issues.push(path+": WhatsApp click did not generate the encoded result summary "+shareUrl);
          await page.locator("#restartBtn").click();
          if((await page.locator("#stepText").textContent())?.trim()!=="Soru 1 / 6" || !(await page.locator("#nextBtn").isDisabled()) || !(await page.locator("#resultSection").isHidden()))
            issues.push(path+": restart did not reset quiz state");
          for(let i=0;i<6;i++){
            await page.locator("#optionsWrap .opt-btn").nth(1).click();
            await advanceQuiz();
          }
          const mid=await page.locator("#scoreNum").textContent();
          const midTier=await page.locator("#tierBadge").textContent();
          if(mid?.trim()!=="57" || midTier?.trim()!=="ÖNCE SÜRECİ DÜZELT")
            issues.push(path+": middle score tier mismatch "+JSON.stringify({mid,midTier}));
          await page.locator("#restartBtn").click();
          for(let i=0;i<6;i++){
            await page.locator("#optionsWrap .opt-btn").last().click();
            await advanceQuiz();
          }
          const low=await page.locator("#scoreNum").textContent();
          const lowTier=await page.locator("#tierBadge").textContent();
          if(low?.trim()!=="16" || lowTier?.trim()!=="YÜKSEK SIZINTI RİSKİ")
            issues.push(path+": minimum score tier mismatch "+JSON.stringify({low,lowTier}));
        }
        if(path === "/404.html") {
          const logo=await page.locator("img.brand-logo").evaluate(img=>({alt:img.alt,loaded:img.complete&&img.naturalWidth>0}));
          if(logo.alt!=="Synapse Automate" || !logo.loaded) issues.push(path+": official 404 logo did not load "+JSON.stringify(logo));
          if(await page.locator(".mark").count()) issues.push(path+": obsolete placeholder mark still present");
        }
        if(path === focusPath) {
          const audit=await page.evaluate(()=>{
            const keyNodes=[...document.querySelectorAll("h1,h2,.lead,.graphic,.stage,.card,.btn,.shell")];
            return {
              missingH1:document.querySelectorAll("h1").length!==1,
              missingCanonical:!document.querySelector('link[rel="canonical"]'),
              shortClickTargets:[...document.querySelectorAll("main a")].filter(e=>e.getBoundingClientRect().height<44).map(e=>e.textContent.trim()).slice(0,8),
              clipped:keyNodes.filter(e=>e.scrollWidth>e.clientWidth+4).map(e=>e.tagName+"."+e.className).slice(0,10)
            };
          });
          if(audit.missingH1||audit.missingCanonical||audit.shortClickTargets.length||audit.clipped.length)
            issues.push(path+" "+viewport.width+"px: "+JSON.stringify(audit));
        }
        await page.screenshot({path:"/tmp/synapse-mobile-qa/"+label+"_"+viewport.width+".png",fullPage:true});
      } catch(e) {issues.push(path+" "+viewport.width+"px: "+String(e).slice(0,300));}
      finally {await page.close();}
    }
  }
} finally {await browser.close();}
console.log(JSON.stringify({status:issues.length?"FAIL":"PASS",tested:paths.reduce((n,p)=>n+((p===focusPath||p==="/")?focusSizes.length:sizes.length),0),issues},null,2));
if(issues.length) process.exit(1);
