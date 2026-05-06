# Kozmos Film Modülü: Mimari Kararlar ve Proje Durumu (Decisions)

Bu belge, Kozmos projesinde Film Modülünün yeniden inşası için alınmış teknik ve mimari kararları (ADR - Architecture Decision Records) içermektedir. **Bu dokümanı okuyan herhangi bir yapay zeka asistanı (örn: Claude), projenin şu anki durumunu, hedeflenen yapıyı ve entegrasyon noktalarını tamamen anlayıp kodlamaya başlayabilir.**

## 1. Projenin Mevcut Durumu ve Gelecek Hali (Wide-Angle View)

**Şu Anki Durum:**
Kozmos; müzik, odaklanma, not tutma (vault) ve küratör modülleri barındıran bir LifeOS (Super App) projesidir. Müzik modülünde yapay zeka destekli bir "DNA" sistemi ve `useMusicStore` başarıyla çalışmaktadır. Ancak "Filmler" bölümü şu anda `CuratorMoviesView.tsx` içerisinde, genel bir `useStore.curatorItems` array'i kullanılarak çok basit bir "İzleme Listesi (Letterboxd benzeri)" şeklinde çalışmaktadır. Filmler için özel bir yapay zeka öneri motoru veya DNA analizi mevcut değildir. 

**Gelecek Hali (Hedef):**
Filmler modülü, mevcut genel `useStore`'dan tamamen koparılıp kendi bağımsız ve izole state yönetimine (`useMovieStore.ts`) kavuşacaktır.
- Müzikte olduğu gibi her filmin yapay zeka (Gemini) tarafından analiz edilmiş bir **MovieDNA**'sı olacaktır (Tempo, Ruh Hali, Görsellik, Temalar vb.).
- Kullanıcının izlediği filmlerden ağırlıklı ortalama bir "Kullanıcı Film DNA'sı" çıkarılacaktır.
- UI, iki ana sekmeden oluşacaktır: **Arşiv** (Mevcut tracker'ın gelişmiş hali + DNA Radar grafiği) ve **Keşfet** (Yapay zeka önerileri).
- Diziler (TV Shows) ileride ayrı bir modül yapılacağı için, bu fazda *yalnızca* Filmlere odaklanılacaktır.

## 2. Maliyet Optimizasyonu ve Hibrit Mimarisi (Kritik Karar)

Kullanıcının izlediği tüm filmleri (örneğin 500 adet) Gemini'ye prompt olarak göndermek token maliyetini inanılmaz artırır. Bu projede maliyetleri "0'a yakın" tutmak için **Filtreleme Backend'e kaydırılmıştır**.

- **Sadece Bağlam Gönderilir:** Gemini'ye sadece kullanıcının genel DNA değerleri ve en sevdiği 3 filmin adı gönderilir. Gemini 25-30 filmlik bir liste (sadece isim ve TMDB ID) döner.
- **Backend Filtreler:** Dönen liste, Backend veya Frontend tarafında kullanıcının `movieLibrary` listesindeki ID'lerle eşleştirilir. İzlenmiş olanlar atılır.
- **Veri TMDB'den Çekilir:** Kalan (izlenmemiş) filmlerin yüksek çözünürlüklü afişleri, özetleri ve puanları Gemini'den istenmez! Tüm bunlar ücretsiz **TMDB API** üzerinden çekilir. Gemini sadece "Akıl/Karar Verici" olarak kullanılır.

## 3. TypeScript Interface ve State Kararları (`useMovieStore.ts`)

Oluşturulacak Zustand store şu modelleri temel almalıdır:

```typescript
export interface MovieDNA {
  pacing: number;         // 0-10
  mood: number;           // 0-10
  complexity: number;     // 0-10
  visuality: number;      // 0-10
  atmosphere: string[];   // ["Cyberpunk", "Claustrophobic"] vb.
  themes: string[];       // ["Revenge", "Coming-of-age"] vb.
  cinematography: string[]; // ["Handheld", "Neon"] vb.
}

export interface MovieItem {
  id: string;             // uuid
  tmdbId: number;         // Eşleştirme için kritik
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number;        // 1-5
  dna?: MovieDNA;
}

interface MovieState {
  movieLibrary: MovieItem[];
  userMovieDNA: MovieDNA | null;
  discoverQueue: MovieItem[]; // AI tarafından önerilmiş keşif havuzu
  // Actions
  addMovie: (movie: MovieItem) => void;
  updateMovieStatus: (id: string, status: MovieItem["status"]) => void;
  rateMovie: (id: string, rating: number) => void;
  analyzeMovieDNA: (tmdbId: number) => Promise<void>;
  recomputeUserDNA: () => void;
}
```

## 4. Backend API Rotaları ve Beklenen Veri Yapıları (Contracts)

### A. `/api/movies/analyze-dna`
- **Görev:** Verilen TMDB ID'sine sahip filmin detaylarını TMDB'den çeker, yönetmen/tür bilgisini Gemini'ye yollar ve `MovieDNA` JSON'u alır.
- **Request:** `{ "tmdbId": 550, "title": "Fight Club" }`
- **Response:** `{ "dna": { "pacing": 8, "mood": 2, ... } }`

### B. `/api/movies/discover`
- **Görev:** Kullanıcının DNA'sına göre yeni filmler bulur.
- **Request:** 
```json
{
  "userDNA": { "pacing": 7, "mood": 4, ... },
  "favoriteMovies": ["Blade Runner", "Dune"],
  "excludeTmdbIds": [550, 680, 27205] 
}
```
- **Response:** 
```json
{
  "recommendations": [
    {
      "tmdbId": 157336,
      "title": "Interstellar",
      "reason": "Bilim kurgu atmosferi ve karmaşık yapısı DNA'nızla %90 eşleşiyor.",
      "posterUrl": "...",
      "year": "2014"
    }
  ]
}
```

## 5. UI/UX Tasarım Kararları

1. **Arşiv Sekmesi:** En üstte kullanıcının DNA Radar Chart'ı (`recharts` veya mevcut `DnaRadarChart` bileşeni ile uyarlanmış) bulunur. Altında grid şeklinde kütüphane.
2. **Keşfet Sekmesi (Çift Mod):** 
   - Sağ üstte "Görünüm Seç" (Grid / Swipe) butonu.
   - **Grid Modu:** Filmler yan yana. Tıklayınca detay ve yapay zeka nedeni (reason) açılır.
   - **Swipe (Tinder) Modu:** `framer-motion` kullanılarak devasa, tekil bir film afişi. Sağa kaydır (veya butona bas) -> `backlog`'a ekle. Sola kaydır -> listeye alma.
3. **Responsive:** Grid yapısı mobilde 1 veya 2 sütun, masaüstünde 4 sütun olmalıdır. Swipe modu ise her cihazda tam ekran (veya modal benzeri bir viewport) kaplamalıdır.
