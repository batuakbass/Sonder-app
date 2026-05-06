# Sprint: Mayıs 2026 — Hafta 1 ve 2

## ✅ Tamamlananlar (Bitmişler)
- **Müzik Küratörü (Kozmos DJ):**
  - Gemini AI destekli "Keşfet" (Kullanıcı zevkine göre akıllı parça seçimi).
  - "Hayal Et" (Doğal dil ile playlist yazdırma, örn: "Yağmurlu bir akşam").
  - "DNA ile Bul" (Koleksiyona eklenen parçaların müzikal parmak izini çıkarıp yeni şarkılar önerme).
  - Spotify OAuth entegrasyonu (Vibe analizi ve Spotify'a playlist kaydetme).
  - Deezer API ile 30 saniyelik ses oynatıcı entegrasyonu.
  - Gemini maliyet optimizasyonu (Flash ve Flash-Lite iki katmanlı model yapısı).
- **Kasa (Vault):**
  - Apple Reminders stili kaydırmalı (Framer Motion) görev/not yönetimi.
- **Mimari:** Next.js 16, Zustand (localStorage), Tailwind CSS 4, PWA Desteği, Dark Theme (Deep Forest/Ivory).

## ⏳ Devam Edenler / Sıradaki En Yüksek Öncelik
**Medya Küratörü (Film, Dizi, Kitap — Letterboxd Stili)**
- **Hedef:** Kullanıcının izlediği/izleyeceği filmleri ve okuduğu kitapları arşivleyebileceği premium bir kütüphane.
- **Teknik Gereksinimler:** 
  - TMDB API (Film ve Diziler için metadata, poster, yönetmen, yıl çekimi).
  - Google Books API (Kitap arama ve kapak çekimi).
- **Özellikler:** 
  - 3 farklı tab (Filmler, Diziler, Kitaplar).
  - Grid tabanlı responsive UI, filtreleme ve sıralama (sorting).
  - Gemini AI ile "Buna benzer karanlık bilim kurgu filmleri" tarzı akıllı öneriler.

## 🔜 Gelecek Sprint Hedefleri (Henüz Başlanmayanlar)
- **Odak (Focus):** Pomodoro veya zamanlayıcı modülü (Premium ve minimalist tasarım).
- **Finans:** Bütçe takibi ve harcama analiz grafikleri.
- **Faz 3 (Supabase Geçişi):** Zustand içindeki yerel verilerin (Kasa, Müzik Koleksiyonu, Film Arşivi) Supabase bulut veritabanına bağlanması, kullanıcı giriş (Auth) ekranları.
- **Playwright Testleri:** E2E (End-to-End) kullanıcı senaryoları testlerinin tamamlanması.
