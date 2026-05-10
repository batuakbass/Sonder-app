# Kozmos App — Kalıcı Proje Hafızası

## Proje Tanımı
Türkçe, mobil-first (414px max-width optimizasyonlu), dark theme kişisel hayat yönetim uygulaması. Temel amaç "Super App" vizyonuyla kullanıcının hayatının her alanını tek bir yerden, premium bir arayüzle yönetmesini sağlamaktır.

## Temel Modüller (5 Sekme)
- **Küratör (Aktif):**
  - **Müzik:** Gemini AI + Spotify + Deezer entegrasyonu ile yapay zeka destekli zevk profilleme, DNA analizi ve doğal dil ile (Prompt) playlist oluşturma.
  - **Medya (Gelecek Planı):** Film, dizi ve kitaplar için Letterboxd/Goodreads tarzı kapsamlı arşivleme. TMDB ve Google Books API'leri kullanılarak dinamik metadata çekimi ve grid tabanlı akıllı filtreleme.
- **Kasa (Aktif):** Notlar + Apple Reminders tarzı kompakt yapılacaklar listesi. Kaydırma (Swipe) destekli etkileşimler.
- **Finans (Gelecek Planı):** Bütçe takibi, harcama kategorileri.
- **Odak (Gelecek Planı):** Timer, görev odağı (Pomodoro benzeri).
- **[+]:** Hızlı eylem/ekleme butonu.

## Tech Stack (Gerçek Durum)
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS (v4)
- **State Management:** Zustand (localStorage persist middleware ile)
- **AI & API Entegrasyonları:** 
  - Google Gemini API (Maliyet optimizasyonu için `2.5-flash` ve `2.5-flash-lite` katmanlı yapısı)
  - Spotify Web API & OAuth (Vibe analizi ve playlist export)
  - Deezer API (Açık müzik araması ve 30sn ses önizlemeleri)
  - *Yakında:* TMDB API (Film/Dizi), Google Books API (Kitap)
- **Gelecek Backend:** Supabase (Faz 3 - Auth ve Bulut Senkronizasyonu)
- **Özellikler:** PWA (Telefona kurulabilir), Framer Motion (Swipe ve Micro-animations)

## Tasarım Dili (Kritik Kurallar)
- **Renkler:** Deep navy/black (#0A0E1A) arka plan, gold/cream (#D4B886, #E8C896) vurgular, muted text için dim gold-gray (#8B7E5A).
- **Tipografi:** Başlıklar için Serif (Noto Serif/Playfair), body için Sans-serif (Inter).
- **Yerleşim:** Kompakt row'lar (Apple Reminders yoğunluğu) ve premium "Glassmorphism" kartlar (border-secondary/15).
- **Kesinlikle YASAK Olanlar:** 
  - Büyük, hantal kartlar ve abartılı dış gölgeler (box shadows)
  - Mor gradientler, gereksiz emoji kullanımı
  - Yuvarlak köşe (border-radius) abartısı
  - Ekranı kaplayan kalabalık aksiyon butonları (Bunun yerine Swipe action veya zarif ikonlar kullanılmalı).

## Projeyi Geliştiren AI İçin Notlar
Bu projede "Kullanıcı Güveni ve Akıcılık" ön plandadır. Eğer bir API (örneğin Gemini veya Spotify) hata verirse, uydurma (mock) veriler yerine kullanıcıya "Yapay zeka şu an meşgul" gibi zarif hata mesajları gösterilmeli ve UI bekleme ekranları (Skeleton loading, status cards) premium hissettirmelidir.
