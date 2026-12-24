# Öneri algoritması

Bu belge, Sondera'nın öneri motorunu koddan okunduğu hâliyle anlatır. Kısa özeti [README](../README.md) içinde. Kodda yer alıp şu an sonuca etki etmeyen parçalar [ayrı bir bölümde](#kodda-olup-şu-an-etkisiz-olanlar) toplandı.

Uygulamada birbirinden bağımsız birkaç öneri yolu var:

| Yol | Yöntem |
|---|---|
| [Film ve dizi keşfi](#film-ve-dizi-keşfi) | Çok kaynaklı aday havuzu, hibrit skor, kalite kapısı, çeşitlendirme |
| [Benzer yapımlar](#benzer-yapımlar) | Seçilen 1-5 yapıma göre 5 sinyalli benzerlik |
| [Yapay zekâya sor](#yapay-zekâya-sor) | Serbest metin, Gemini, TMDB doğrulaması |
| [Müzik](#müzik) | Gemini ve benzer sanatçı servisleri |
| [Kitap](#kitap) | Gemini ve Google Books |

## Film ve dizi keşfi

Kaynak: [`discover/route.ts`](../web/src/app/api/movies/discover/route.ts), [`discoverPipeline.ts`](../web/src/lib/recommender/discoverPipeline.ts). Dizi tarafı aynı akışı kullanır, farkları [aşağıda](#dizilerde-farklar).

### 1. Zevk profili

Puanlardan çıkarılır ve 5 dakika önbellekte tutulur ([`userTasteProfile.ts`](../web/src/lib/recommender/userTasteProfile.ts)).

| Bilgi | Nasıl hesaplanıyor |
|---|---|
| Embedding merkezi | 6 ve üzeri puanlı yapımların embedding ortalaması |
| Kişi yakınlığı | Puan ağırlığı × rol ağırlığı, kişi başına toplanır |
| Tür yakınlığı | 6 ve üzeri puanlardan, türde en az 2 yapım varsa. Yakın tarihli puanlar daha etkili |
| Tema sıklığı | Standart etiketler; 8 ve üzeri puanlı yapımlar 2 kat sayılır |
| 4 favorinin merkezi | Seçilen favorilerin 8 DNA eksenindeki ortalaması |
| Olumsuz profil | 4 ve altı puanlardan sevilmeyen tür ve yönetmenler |

Ağırlıklar:

- **Puan (kişi yakınlığı):** 10 → 100, 9 → 60, 8 → 32, 7 → 16, 6 → 8, 6'nın altı 0.
- **Rol:** yönetmen ve başrol 1.0; sonraki oyuncular 0.65, 0.45, 0.30, 0.20; geri kalanlar 0.12.
- **Zaman (tür yakınlığı):** son 90 gün 1.2, 1 yıla kadar 1.0, 1-2 yıl 0.7, daha eski 0.5.

Olumsuz profilde az sayıda kötü puanın bir türü tümden elememesi için Bayesçi düzeltme uygulanır. 15'ten az puanı olan kullanıcı "yeni kullanıcı" sayılır ve daha gevşek kurallardan geçer.

### 2. Aday havuzu

Filmlerde 12 kaynak paralel çalışır. Biri yanıt vermezse diğerleriyle devam edilir.

| Kaynak | En fazla |
|---|---|
| Gemini önerileri (zevk profiliyle, TMDB'de doğrulanır) | 12 |
| TMDB "recommendations" | |
| TMDB "similar" | |
| Trakt ilişkili yapımlar | 5 |
| TMDB anahtar kelime araması (en baskın 8 kelime) | 12 |
| Profile göre TMDB keşfi (sevilen tür ve yönetmenler) | |
| Sevilen 6 yönetmen ve 6 oyuncunun filmografisi | 18 |
| Yüksek puanlı filmlerin ortak filtreleme komşuları | 18 |
| Embedding merkezine en yakın yapımlar (pgvector) | 18 |
| Dizi zevkinden filme geçiş | 12 |
| Veritabanında tema eşleşmesi | 18 |
| Seçilen temalar (yalnızca Anahtar Kelimeler sekmesinde) | 30 |

Havuza girerken TMDB puanı en az 4.0 ve oy sayısı en az 5 olmalı. Yeni olmayan kullanıcıda sınır 5.2 puan ve 20 oydur. Kaynaklar sırayla karıştırılır, tekrarlar çıkarılır. Kütüphanedekiler ve son 30 günde gösterilenler elenir, sonra kullanıcının tür, yıl ve IMDb filtreleri uygulanır.

### 3. Hibrit skor

Her sinyal 0-1 arasına getirilir ve ağırlığıyla çarpılıp toplanır ([`hybridScorer.ts`](../web/src/lib/recommender/hybridScorer.ts)). Kodda 13 sinyal tanımlı, 11'i skoru gerçekten etkiliyor:

| Sinyal | Ağırlık | Anlamı |
|---|---|---|
| `person` | 0.20 | Adaydaki yönetmen ve ilk 5 oyuncudan en sevilenin yakınlığı |
| `favoritesMatch` | 0.12 | 4 favorinin DNA merkezine yakınlık. Favorileri en çok tanımlayan eksenler daha ağır |
| `cf` | 0.11 | Ortak filtreleme: MovieLens 25M komşuları, yoksa embedding komşuları |
| `themeMatch` | 0.10 | En baskın 15 temayla eşleşme |
| `genreMatch` | 0.09 | En sevilen eşleşen türün yakınlığı |
| `embedding` | 0.08 | Embedding merkezine kosinüs benzerliği |
| `ai` | 0.07 | Gemini'nin öneri listesindeki sırası |
| `decadeMatch` | 0.07 | Yapımın on yılı izleniyor mu |
| `crossDomain` | 0.05 | Film ve dizi zevki arasındaki DNA köprüsü |
| `external` | 0.02 | Dış kaynağın kendi listesindeki sırası |
| `novelty` | 0.01 | Yenilik. Geçmiş önceden elendiği için pratikte sabit |
| `customList` | 0.08 | [Şu an etkisiz](#kodda-olup-şu-an-etkisiz-olanlar) |
| `tagOverlap` | 0.00 | Skordan çıkarıldı, yalnızca kalite kapısında kullanılıyor |

Anahtar Kelimeler sekmesinde tema seçilirse `themeMatch` 0.27'ye çıkar, `favoritesMatch` aynı kalır, diğerleri orantılı küçülür. En az 30 aday varsa Gemini Flash-Lite temaya uymayanları işaretler ve onların tema puanı 0.3 ile çarpılır.

### 4. Çarpanlar

| Çarpan | Aralık |
|---|---|
| Sevilmeyen tür cezası | 0.5 - 1.0 |
| On yıl uyumu | Hiç izlenmeyen on yıl 0.3, izlenen 1.15 |
| IMDb ve Metascore kalitesi (OMDb, yalnızca filmler, ilk 20 aday) | 0.8 - 1.2 |
| Kullanıcının yayın platformunda bulunması (ilk 50 aday) | 1.15 |

Ekrandaki uyum yüzdesi bu skorun okunabilir bir ölçeğe çevrilmiş hâlidir, olasılık değildir. Örneğin 0.2 skoru %62, 0.45 skoru %82 olarak görünür.

### 5. Kalite kapısı

[`profileRelevanceGate.ts`](../web/src/lib/recommender/profileRelevanceGate.ts), en az 15 puanı olan kullanıcıda şunları ister:

- En az bir profil sinyali 0.15 veya üzeri olmalı. Tek dayanak embedding ise 0.75 gerekir.
- Sevilmeyen yönetmen ya da güçlü biçimde sevilmeyen tür elenir.
- TMDB puanı 5.5'in altındakiler elenir. 6.0'ın altındakiler ve 100'den az oy alanlar yalnızca güçlü bir kişi veya ortak filtreleme sinyaliyle geçer.
- 1970 öncesi yapımlar da güçlü bir sinyal ister.

20'den az aday kalırsa eşikler gevşetilir. Yeni kullanıcıda yalnızca temel kalite sınırı ve yönetmen elemesi uygulanır.

### 6. Son liste

1. **Tekrar önleme:** Yönetmen başına en fazla 2 yapım. En az 30 puanı olanlarda, bilinen bir türle eşleşmeyen adaylar da çıkar.
2. **Çeşitlendirme (MMR, λ = 0.7):** Birbirine çok benzeyen yapımların art arda gelmesini önler. Yalnızca "yapay zekâ" sıralamasında çalışır; IMDb, yıl ve rastgele sıralamalar olduğu gibi kalır.
3. **Gemini ile yeniden sıralama:** İlk 50 aday değerlendirilir ve Türkçe gerekçe yazılır. En az 10 puan ister ve yalnızca Anahtar Kelimeler sekmesinde çalışır. 12 saniyede yanıt gelmezse algoritmanın sırası korunur.
4. **Keşif payı:** 15 önerinin son 2'si, listeye giremeyen adaylardan farklı kaynaklar denenerek seçilir.
5. **"Neden bu?":** Pencere, skora en çok katkı veren 3 sinyali gösterir ([`RecommendationReasonModal.tsx`](../web/src/components/RecommendationReasonModal.tsx)). Tema ve tür eşleşmesi bu listeye henüz dahil değil.

### Dizilerde farklar

- Filmografi kaynağı ve OMDb kalite çarpanı yoktur.
- Kişi sinyali oyuncuları değil, yalnızca dizinin yaratıcılarını kullanır.
- MovieLens yalnızca film içerdiği için ortak filtreleme embedding komşularına dayanır.
- Çapraz geçiş film zevkinden diziye doğrudur.

## Benzer yapımlar

Kaynak: [`similarItems.ts`](../web/src/lib/recommender/similarItems.ts). Adaylar embedding yakınlığı, ortak filtreleme ve ortak etiketlerden toplanır.

| Sinyal | Ağırlık |
|---|---|
| Embedding benzerliği | 0.30 |
| Ortak filtreleme | 0.25 |
| Etiket örtüşmesi | 0.20 |
| Ortak yönetmen ve oyuncu (yalnızca film) | 0.15 |
| Tür örtüşmesi | 0.10 |

Bu liste kişisel zevke göre değil, seçilen yapıma göre kurulur.

## Yapay zekâya sor

Kullanıcı ne istediğini serbest metinle yazar. Yanıt Gemini 2.5 Flash'tan, derin modda Gemini 2.5 Pro'dan gelir; derin mod günlük kotadan 5 kat düşer. Öneriler TMDB'de aranır, puanı 5.5'in veya oyu 20'nin altında kalanlar ile kütüphanedekiler çıkarılır. En fazla 15 öneri döner.

## Müzik

Kaynak: [`music/recommend/route.ts`](../web/src/app/api/music/recommend/route.ts). Film tarafındaki ağırlıklı skor burada yoktur.

1. Gemini; türler, sanatçılar, ruh hali, dinleme geçmişi ve varsa Spotify verisine göre 14 sanatçı önerir.
2. Liste Last.fm, ListenBrainz ve MusicBrainz'deki benzer sanatçılarla, Spotify panelinde ayrıca Spotify önerileriyle genişletilir (en fazla 30 sanatçı).
3. Parçalar Deezer'dan alınır. Sanatçı ve albüm başına 1 parça, toplam en fazla 20 parça kalır.

## Kitap

Kaynak: [`books/discover/route.ts`](../web/src/app/api/books/discover/route.ts). Gemini, kitap DNA'sı ve sevilen kitaplara göre 20 öneri üretir. Google Books'ta bulunanlardan en fazla 15'i gösterilir. Ağırlıklı skor yoktur.

## Kodda olup şu an etkisiz olanlar

Geliştirmeye dönüldüğünde bakılacak noktalar. Hepsi kod okunarak bulundu, canlı veriyle ölçülmedi.

| Parça | Durum |
|---|---|
| Çeşitlendirmede hibrit skor | MMR, toplam skor yerine yalnızca `embedding` bileşenini kullanıyor. Varsayılan sıralamada hibrit skor yüzdeyi belirliyor, sırayı ise büyük ölçüde embedding benzerliği belirliyor |
| Keşfet'te Gemini sıralaması | Yalnızca sıralama seçimi boşken çalışıyor. Keşfet her zaman bir seçim gönderdiği için orada devreye girmiyor |
| `customList` sinyali | Beklediği yönetmen ve oyuncu kimlikleri adaylara eklenmiyor, bu yüzden hep 0. Skor cezasının yönetmen kısmı da aynı nedenle çalışmıyor |
| Keşif payının öğrenmesi | Thompson örneklemesi var, fakat geri bildirim başka bir bellek alanına yazılıyor. Seçim fiilen rastgele |
| On yıl dağılımı | Oran yerine adet geliyor. Bir film izlenen on yıl ile yüz film izlenen aynı puanı alıyor |
| Ortak filtrelemede zaman etkisi | Puan tarihi gönderilmediği için etkisiz |
| Müzik ve kitaptan filme geçiş | Ortak DNA uzayı bunları destekliyor, fakat keşif akışı yalnızca film ve dizi arasında geçiş yapıyor |
| A/B varyantları | `hybrid_full` ve `hybrid_v2_rerank` aynı ağırlıkları kullanıyor |
| Gemini'ye son gösterilenler listesi | Film kayıtları farklı bir adla arandığı için boş dönüyor. 30 günlük eleme bundan etkilenmiyor |
| Arayüzden çağrılmayan rotalar | `music/discover`, `people/discover`, `cross-domain/recommend` |
| Cümleyle açıklama (`whySignals`) | Sunucuda üretiliyor, arayüzde gösterilmiyor. Yönetmen adı adaylara eklenmediği için kişi açıklaması da boş kalıyor |
| Kullanılmayan modüller | `customListsBoost`, `features`, `moodFilter`, `rarityWeights`, `scorer` |
