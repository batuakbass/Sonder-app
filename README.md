# Sondera

**Film, dizi, kitap ve müzik için kişisel kültür küratörü.**

Sondera, izlediğin, okuduğun ve dinlediğin her şeyi tek arşivde toplar. Her esere yapay zekâyla bir "DNA" profili çıkarır ve önerilerini bu profillere göre yapar. Mobil öncelikli bir PWA'dır ve telefona uygulama gibi kurulabilir.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-pgvector-3ecf8e?logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-2.5_Flash-4285f4?logo=googlegemini&logoColor=white)

> **Durum:** Geliştirmeye şu an ara verildi, ileride devam edecek. Yayında bir demosu yok. Kod, kendi API anahtarlarınla yerelde çalıştırılabilir.

*Sondera is a personal culture curator for films, series, books and music. It builds an AI-generated "DNA" profile for each title and feeds it into a hybrid recommendation engine. Development is currently paused and will resume later. There is no live demo.*

![Keşfet ekranı: uyum yüzdeleriyle film önerileri](docs/images/kesfet.png)

<p>
  <img src="docs/images/profil.png" alt="Profil ekranı: 8 boyutlu DNA özeti" width="74%">
  <img src="docs/images/mobil-arsiv.png" alt="Mobil film arşivi" width="23%">
</p>

<sub>Görüntüler uygulamanın kendisinden, örnek verilerle alındı. Afişler yer tutucudur, uyum yüzdeleri ve profil değerleri temsilidir.</sub>

## Özellikler

| Alan | Neler var |
|---|---|
| **Filmler ve diziler** | Arşiv, puanlama, benzer içerikler, kişiselleştirilmiş keşif. Letterboxd (ZIP) ve Serializd geçmişini içe aktarma |
| **Müzik** | Spotify bağlantısı, çalma listesi yönetimi, metinden çalma listesi, 30 saniyelik önizleme |
| **Kitaplar** | Google Books araması, kitap DNA'sı ve öneriler |
| **Profil** | Zevk profili, 4 favori, en sevilen yönetmen ve oyuncular, "seni en çok şekillendiren filmler" |
| **Puanlar** | Film ve dizi detayında IMDb, Rotten Tomatoes, Metacritic, Letterboxd, Trakt ve Roger Ebert puanları bir arada (MDBList üzerinden). Arşiv MDBList puanına göre sıralanabilir |
| **Takvim** | Yaklaşan film ve diziler, tarihe veya popülerliğe göre sıralama, "kaç gün kaldı" bilgisi. İstediğini kendi takvimine eklersin |
| **Listeler** | MDBList'ten gelen tema listeleri |

## DNA nedir?

Bir film ya da dizi, her biri 0-10 arasında puanlanan 8 eksenle tanımlanır:

> tempo · ruh hali · karmaşıklık · görsellik · diyalog yoğunluğu · anlatı doğrusallığı · duygusal yoğunluk · gerçekçilik

Örneğin yavaş tempolu, görselliği güçlü ve karanlık filmlere yüksek puan veriyorsan profilin o eksenlere kayar, benzer DNA'lı yapımlar öne çıkar. Türler arası öneri için bütün DNA'lar ortak bir uzaya çevrilir; böylece müzik zevkinden filme köprü kurulabilir.

## Öneri motoru nasıl çalışıyor?

```mermaid
flowchart LR
  A[Aday havuzu<br/>TMDB + Gemini] --> B[Hibrit skorlama]
  B --> C[MMR ile<br/>çeşitlendirme]
  C --> D[Gemini ile<br/>yeniden sıralama]
  D --> E[Öneri +<br/>'Neden bu?']
```

Hibrit skor birden çok sinyalin ağırlıklı toplamıdır. En etkili olanlar:

| Sinyal | Ağırlık |
|---|---|
| Sevilen yönetmen ve oyuncular | 0.20 |
| 4 favorinin DNA merkezine yakınlık | 0.12 |
| Ortak filtreleme (MovieLens 25M) | 0.11 |
| Tema eşleşmesi | 0.10 |
| Tür eşleşmesi | 0.09 |

Ağırlıkların tamamı [`hybridScorer.ts`](web/src/lib/recommender/hybridScorer.ts), akışın kendisi [`discoverPipeline.ts`](web/src/lib/recommender/discoverPipeline.ts) içinde.

## Teknik öne çıkanlar

- **Hibrit öneri motoru:** İçerik benzerliği, kişi yakınlığı, ortak filtreleme ve dil modeli sıralaması tek skorda birleşir. Skorun bileşenleri kullanıcıya "Neden bu?" olarak açıklanır.
- **Yapay zekâ maliyet kontrolü:** Muhakeme isteyen işler Flash'a, basit işler daha ucuz Flash-Lite'a gider. DNA sonuçları önbelleğe alınır, kullanıcı başına günlük kota vardır.
- **Dayanıklılık:** Dış API çağrılarında devre kesici (circuit breaker) ve hız sınırlama kullanılır.
- **Arka plan işleri:** Toplu DNA analizi gibi uzun işler Inngest kuyruğunda çalışır.
- **Ortak filtreleme ETL'i:** MovieLens 25M üzerinde ALS ile film komşulukları çıkarılıp Postgres'e yazılır.

Bazı kararların gerekçesi [`docs/decisions.md`](docs/decisions.md) içinde.

## Teknolojiler

- **Arayüz:** Next.js 16 (App Router), React 19, Tailwind CSS 4, Framer Motion, Zustand
- **Veri:** Supabase (Postgres, Auth, pgvector)
- **Yapay zekâ:** Google Gemini 2.5 Flash / Flash-Lite ve Gemini embedding
- **Arka plan işleri:** Inngest
- **ETL:** Python (`implicit` ile ALS)

## Kullanılan API'ler

| Alan | API | Ne için |
|---|---|---|
| Film ve dizi | [TMDB](https://www.themoviedb.org) | Yapım bilgileri, afişler, oyuncular, takvimdeki yaklaşan yapımlar |
| | [MDBList](https://mdblist.com) | Rotten Tomatoes dahil farklı sitelerin puanları ve tema listeleri |
| | [OMDb](https://www.omdbapi.com) | IMDb puanları |
| | [Trakt](https://trakt.tv) | Trend ve benzer yapımlar |
| | [Wikipedia](https://www.wikipedia.org) / Wikidata | Öneri penceresindeki kısa özetler |
| Müzik | [Spotify](https://developer.spotify.com) | Hesap bağlantısı, dinleme verisi, çalma listeleri |
| | [Deezer](https://developers.deezer.com) | Şarkı arama ve 30 saniyelik önizleme |
| | [Last.fm](https://www.last.fm/api) | Benzer sanatçılar ve etiketler |
| | [MusicBrainz](https://musicbrainz.org), [ListenBrainz](https://listenbrainz.org) | Sanatçı ilişkileri ve ek öneri adayları |
| | [Discogs](https://www.discogs.com/developers) | Yayınların tür ve stil bilgisi |
| | [AcousticBrainz](https://acousticbrainz.org) | Spotify ses özellikleri alınamazsa yedek kaynak |
| Kitap | [Google Books](https://developers.google.com/books) | Kitap arama ve kapaklar |
| Yapay zekâ | [Google Gemini](https://ai.google.dev) | DNA analizi, embedding ve öneri sıralama |

## Yerelde çalıştırma

Repoda hiçbir anahtar bulunmaz; servislerin hepsi için kendi hesabın gerekir.

Gerekenler: Node.js 20.9+, bir [Supabase](https://supabase.com) projesi, [Gemini](https://aistudio.google.com/apikey) ve [TMDB](https://www.themoviedb.org/settings/api) API anahtarları.

**1. Projeyi indir**

```bash
git clone https://github.com/batuakbass/Sonder-app.git
cd Sonder-app/web
npm install
```

**2. Ortam değişkenlerini doldur**

```bash
cp .env.example .env.local
```

Zorunlu ve opsiyonel anahtarlar [`web/.env.example`](web/.env.example) içinde açıklamalı.

**3. Veritabanını kur**

[`web/supabase/migrations`](web/supabase/migrations) içindeki dosyaları Supabase SQL Editor'de **dosya adı sırasıyla** çalıştır. İlk dosya `0000_base_schema.sql`.

**4. Girişi ayarla**

- Supabase → Authentication bölümünde Google sağlayıcısını aç ve `http://localhost:3000/api/auth/callback` adresini yönlendirme listesine ekle.
- Müzik modülü için Spotify Developer Dashboard'a `http://127.0.0.1:3000/api/auth/spotify/callback` adresini ekle. Spotify `localhost` kabul etmediği için müzik özelliklerini `127.0.0.1` üzerinden aç.

**5. Çalıştır**

```bash
npm run dev
```

Uygulama `http://localhost:3000` adresinde açılır.

### Opsiyonel

- **Ortak filtreleme verisi:** MovieLens komşuluk tablosu için [`etl/README.md`](etl/README.md).
- **Arka plan işleri:** Toplu DNA analizi gibi işleri yerelde denemek için `npx inngest-cli@latest dev`.

## Komutlar

`web/` klasöründe çalıştırılır:

| Komut | İş |
|---|---|
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run test:smoke` | API smoke testleri (geliştirme sunucusu açıkken) |

## Klasör yapısı

```
web/
  src/app/              sayfalar ve API rotaları
  src/components/       arayüz bileşenleri
  src/lib/recommender/  öneri motoru
  src/lib/external/     dış API istemcileri
  src/lib/inngest/      arka plan işleri
  src/store/            Zustand store'ları
  supabase/migrations/  veritabanı şeması
etl/                    MovieLens → item_neighbors
docs/                   mimari kararlar ve ekran görüntüleri
```

## Teşekkür

Film ve dizi verileri başta [TMDB](https://www.themoviedb.org) olmak üzere yukarıdaki kaynaklardan gelir. Bu ürün TMDB API'sini kullanır ancak TMDB tarafından onaylanmamış veya sertifikalandırılmamıştır. Ortak filtreleme verisi [MovieLens 25M](https://grouplens.org/datasets/movielens/25m/) veri setinden türetilmiştir.
