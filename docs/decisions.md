# Proje Kararları (Architecture & Design Decisions)

## 2026-05-04 | İki Katmanlı AI Model Stratejisi (Gemini API)
- **Karar:** AI çağrılarında maliyet optimizasyonu için iki farklı model kurgulandı. `recommend`, `match-dna` ve `analyze-dna` gibi kalite-kritik (muhakeme gerektiren) işlemler için **gemini-2.5-flash** modeli `thinkingBudget` (kontrollü düşünme) ile kullanılırken; vibe analizi ve prompt-to-playlist gibi tali/üretken işler için 6 kat daha ucuz olan ve düşünme gerektirmeyen **gemini-2.5-flash-lite** modeli seçildi.
- **Neden:** `flash` modelindeki sınırsız "thinking" tokenları faturayı aşırı şişiriyor ve kesilmelere (MAX_TOKENS hatası) yol açıyordu. Yeni kurgu ile hem kalite korundu hem de maliyet %60 oranında düşürüldü.

## 2026-05-04 | Spotify & Deezer Hibrit Kullanımı
- **Karar:** Müzik modülünde şarkı aramaları ve önizlemeleri (preview) Deezer API'sinden, kullanıcının profil (vibe) analizi ve playlist dışa aktarımı Spotify OAuth üzerinden yapılıyor.
- **Neden:** Spotify API'si şarkı dinletmek için Premium token ve karmaşık yetkilendirmeler isterken, Deezer API'si herkese açık ve %100 önizleme sunuyor. Ancak kişisel veriler Spotify'da olduğu için hibrit bir mimari en iyi "Küratör" deneyimini veriyor.

## 2026-05-04 | Müzik Onboarding Akışı Esnekliği
- **Karar:** Uygulamayı tamamen kilitleyen zorunlu Onboarding adımları kaldırıldı. Müzik türü ve sanatçı seçimi sadece "Keşfet" sekmesi için zorunlu (sanatçı seçimi Atla ile geçilebilir) kılındı.
- **Neden:** Kullanıcıların "DNA" ve "Hayal Et" özelliklerini hemen kullanabilmesi için sürtünme (friction) azaltıldı.

## 2026-05-03 | Kart Layout → Checklist Geçişi (Kasa Modülü)
- **Karar:** Kasa sayfasındaki kart-bazlı layout iptal edildi ve düz liste (flat list) düzenine geçildi. (Apple Reminders + Things 3 stili)
- **Neden:** Görüntü kirliliğini ve kaydırma ihtiyacını azaltmak.

## 2026-05-03 | Teknoloji Yığını: Next.js + Zustand + Tailwind + Framer Motion
- **Karar:** Single Page App mantığında, local storage persistli Zustand, 414px mobil-first PWA destekli Next.js 16 ve kaydırma (swipe) animasyonları için Framer Motion kullanılması.
- **Neden:** "Super App" hissiyatını yakalamak için anında tepki veren (optimistic UI) ve uygulama gibi davranan bir frontend mimarisi kurmak.

## Gelecek Kararlar | Medya Küratörü (Letterboxd Stili)
- **Plan:** TMDB API (The Movie Database) kullanılarak film ve dizi arşivi, Google Books API kullanılarak kitap arşivi yapılacak. Listeler (İzlendi, İzlenecek, Favori) Zustand üzerinden yönetilecek. AI desteğiyle "Bu filme benzeyen koyu temalı filmler" gibi prompt-based öneriler eklenecek.
