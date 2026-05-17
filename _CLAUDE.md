# Kozmos App (Sondera) — Kalıcı Proje Hafızası ve Yapay Zeka (AI) Rehberi

Bu dosya, Kozmos projesi üzerinde çalışacak Claude, Gemini veya diğer yapay zeka asistanları için **ana kaynak dosyasıdır**. Projeye her başladığınızda veya büyük bir özellik geliştireceğinizde buradaki güncel kuralları, mimariyi ve son durumu okumanız kritik önem taşır.

## 1. Proje Vizyonu
Türkçe ağırlıklı, mobil-first (414px max-width optimizasyonlu), dark theme kişisel hayat yönetim ve kürasyon uygulaması (LifeOS / Super App). 
**Sondera** kod adıyla da bilinir. 
Temel amaç, kullanıcının finans, odak, notlar ve özellikle eğlence (müzik, film, dizi, kitap) tüketimini yapay zeka (Gemini AI) ile derinlemesine analiz edip premium bir deneyim sunmaktır.

## 2. Güncel Modüller ve Entegrasyonlar
Projeye "Küratör" modülü odaklı büyük yenilikler eklenmiştir. Mevcut durum şöyledir:

- **Küratör (Aktif ve Gelişmiş):**
  - **Müzik:** Spotify OAuth (Control Hub, Playlist yönetimi ve playback), Deezer API (30sn önizleme), Gemini AI entegrasyonu ile zevk profilleme ve "DNA Analizi" tabanlı akıllı öneriler.
  - **Medya (Film & Dizi) - DNA Devrimi:** Letterboxd ve Serializd üzerinden CSV/JSON formatında veri import imkanı. İçe aktarılan verilerin TMDB kullanılarak otomatik metadata çözümü (batch resolver). İzlenen içeriklerin **8 eksenli radar kartları (Radar Charts)** ile derin analiz edilmesi ve filtrelenebilmesi.
  - **Discover (Keşfet) Akışı:** Filtreleme ve sıralama yetenekleri. Her AI önerisi için sistemin şeffaflığını artıran "Neden bu? (Why this?)" açıklamalı modallar.

- **Kasa (Vault - Aktif):** Notlar + Apple Reminders tarzı kompakt yapılacaklar listesi. Framer Motion destekli kaydırma (swipe) eylemleri.
- **Finans (Ledger - Aktif/Geliştiriliyor):** Vadesiz bakiye, yatırımlar ve hedeflerin yönetimi.
- **Odak (Focus - Aktif/Geliştiriliyor):** Görev ve süre (Pomodoro benzeri) bazlı odak seansları.

## 3. Tech Stack (Gerçek Durum)
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS (v4)
- **State Management:** Zustand (localStorage persist middleware ile)
- **Animasyonlar:** Framer Motion (Swipe, micro-animations, radar chart geçişleri)
- **API ve Backend İşlemleri:**
  - Vercel Serverless Functions
  - Inngest (Arka plan işleri, Batch DNA analizi için)
  - Supabase (Veritabanı / Auth mimarisi - Geçiş sürecinde)
- **Yapay Zeka ve Veri Servisleri (11+ API Entegrasyonu):** 
  - **AI Motoru:** Google Gemini API (2.5-flash ve 2.5-flash-lite)
  - **Müzik Küratörü:** Spotify Web API (OAuth, Playback), Deezer API (30sn önizleme), Last.fm API, ListenBrainz API, Discogs API (Derin metadata ve müzik DNA'sı)
  - **Medya Küratörü (Film & Dizi):** TMDB API, OMDb API, Trakt API (İzleme geçmişi ve alternatif metadata)
  - **Kitap Küratörü:** Google Books API

## 4. Tasarım Dili (Kritik Kurallar)
Kullanıcı deneyimi en üst düzey (premium) olmalıdır. "Wow" efekti yaratmak zorunludur:
- **Renkler:** Deep navy/black (`#0A0E1A`) arka plan, gold/cream (`#D4B886`, `#E8C896`) vurgular, muted text için dim gold-gray (`#8B7E5A`). Asla standart kırmızı, mavi gibi jenerik renkler kullanmayın.
- **Tipografi:** Başlıklar için Serif (Noto Serif/Playfair vb.), body için Sans-serif (Inter).
- **Yerleşim ve Bileşenler:** "Glassmorphism" kartlar (`border-secondary/15`), kompakt satırlar. 
- **YASAKLAR:** Büyük ve hantal kartlar, abartılı dış gölgeler, yuvarlak köşe abartısı, gereksiz emojiler, düz renkte çirkin UI'lar. TailwindCSS'i sadece bu estetik kurallar çerçevesinde kullanın. Dinamik hissettirmesi için hover efektleri ve mikro animasyonları her zaman ekleyin.
- **Güvenilirlik (Null-Safety):** Özellikle Radar Chart ve dış API'lerde (Spotify, Letterboxd) veri eksik geldiğinde uygulamanın çökmesini engelleyin (`undefined` kontrolleri). API yanıt vermediğinde premium skeleton loader'lar ve "Yapay zeka şu an meşgul" gibi zarif hata mesajları kullanın.

## 5. Son Geliştirmeler (Güncel Değişimler - Changes)
AI modellerine (bana) bağlam sağlaması için en son nelerin yapıldığı:
1. **DNA Devrimi:** Müzik ve sinema alışkanlıklarını 8 eksenli radar grafiklerine döken algoritmalar geliştirildi.
2. **Dış Veri Aktarımı (ETL):** Letterboxd ve Serializd platformlarından kullanıcının geçmiş verilerini içeri alan, TMDB API'den metadata çeken import/parse mekanizmaları yazıldı.
3. **Spotify Hub Optimizasyonu:** Birleşme (merge) sonrası API rotalarındaki çakışmalar düzeltildi. Playback ve playlist kontrolleri `MusicDiscoveryView` içerisine başarıyla oturtuldu.
4. **Performans ve Hata Giderme:** Radar bileşenlerinde boş veri gelmesi sonucu oluşan UI çökmeleri engellendi (Null-safety guards). Sidebar animasyonları iyileştirildi. Vercel ortamında AI modellerine olan API bağlantı süreleri ve "cannot read properties of undefined" asistan çökme hataları çözüldü.

> **AI İÇİN NOT:** Herhangi bir dosya güncellerken ya da yeni bir modül eklerken mutlaka bu "DNA tabanlı öneri", "Premium ve koyu tasarım", ve "Null-safety/Error-handling" prensiplerine sadık kal. Geçici (placeholder) görseller yerine estetiği bozmayacak yapılar kullan.
