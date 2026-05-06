# Kozmos Film Modülü: Operasyonel Sprint (Task List)

Bu belge, Kozmos uygulamasının Film Modülünün inşası için gerekli teknik adımları içermektedir. **Bu dokümanı okuyan yapay zeka (Örn: Claude), bu adımları sırasıyla uygulayarak tüm sistemi ayağa kaldırabilir.**

## Aşama 1: State Yönetimi (Zustand)
1. **Dosya:** `web/src/store/useMovieStore.ts` oluşturun.
2. **İçerik:** `decisions.md` içerisindeki TypeScript interface'lerini (`MovieDNA`, `MovieItem`, `MovieState`) birebir uygulayın.
3. **Zustand Persist:** Store'un localStorage'a kaydedilmesi için `persist` middleware'ini kullanın. `movieLibrary`, `userMovieDNA` ve `discoverQueue` verileri kalıcı (persistent) olmalıdır.
4. **DNA Hesaplama Mantığı:** `recomputeUserDNA` fonksiyonunu yazın. Bu fonksiyon `movieLibrary` içindeki `rating >= 4` olan filmlerin `dna` özelliklerinin ortalamasını alarak `userMovieDNA`'yı güncellemelidir. (Ortalama alınamayan array/string dizileri için en çok tekrar edenleri/frekansı baz alın).

## Aşama 2: Backend API Rotaları (Yapay Zeka ve Veri Çekme)
1. **Dosya:** `web/src/app/api/movies/analyze-dna/route.ts` oluşturun.
   - **Gereksinimler:** Gelen `tmdbId` ile TMDB API'den (`https://api.themoviedb.org/3/movie/{id}?api_key={KEY}`) filmin detayını (overview, genres) çekin.
   - Bu veriyi Gemini'ye (`web/src/lib/gemini.ts` içindeki `callGemini` ile) göndererek JSON formatında `MovieDNA` nesnesi dönmesini sağlayın. (Prompt'ta `decisions.md`'deki property'leri isteyin).
   - Çıktıyı frontend'e döndürün.

2. **Dosya:** `web/src/app/api/movies/discover/route.ts` oluşturun.
   - **Gereksinimler:** Gelen `userDNA` ve `favoriteMovies` bilgisini Gemini'ye gönderip 25 adet TMDB ID'si (`[{ tmdbId: 123, reason: "..." }]`) isteyin.
   - **Filtreleme:** Gelen diziden, body'den alınan `excludeTmdbIds` listesinde olanları çıkartın (filter).
   - **Zenginleştirme:** Kalan filmler için paralel (`Promise.all`) TMDB istekleri atarak filmin adını, poster path'ini ve yılını alın. 
   - Nihai listeyi (en fazla 15-20 film) frontend'e JSON olarak dönün.

## Aşama 3: Arayüz (UI) - Arşiv Sekmesi
1. **Dosya:** `web/src/components/views/CuratorMoviesView.tsx` dosyasını tamamen güncelleyin.
2. **Sekme Yapısı:** Sayfanın en üstüne iki adet geçiş butonu ekleyin: `Arşiv` ve `Keşfet`. State: `const [activeTab, setActiveTab] = useState<"archive" | "discover">("archive");`
3. **Arşiv Görünümü:**
   - Eğer `userMovieDNA` varsa, mevcut `DnaRadarChart` bileşenini kullanarak en üste ortalanmış şekilde bir Radar grafiği çizin. (Radar grafiği komponenti müzikteki ile uyumlu çalışacak şekilde prop ayarlarını yapın).
   - `useMovieStore`'dan `movieLibrary` verisini çekip, "Şu An İzlenenler", "İzlenenler" ve "Bekleyenler" olarak CSS Grid ile estetik şekilde listelemeyi sağlayın. Hover menüleri koruyun veya geliştirin.

## Aşama 4: Arayüz (UI) - Keşfet Sekmesi (Izgara ve Swipe)
1. **Keşfet Alt Yapısı:** `activeTab === "discover"` ise bu görünümü yükleyin.
2. **Görünüm Seçici:** Sağ üstte `const [viewMode, setViewMode] = useState<"grid" | "swipe">("grid");` değiştiren bir buton koyun.
3. **Yapay Zeka Keşif Motorunu Tetikleme:** Sayfa açıldığında veya bir butona basıldığında `/api/movies/discover` rotasına istek atın. Dönen veriyi store'daki `discoverQueue` dizisine atayın.
4. **Izgara (Grid) Modu:** Gelen filmleri 3 veya 4 kolonlu şekilde dizin. Üzerine tıklandığında `reason` (Neden önerildi) açıklamasını gösteren şık bir bilgi kutusu (tooltip/modal) açın. Ekleye basınca `movieLibrary`'ye `backlog` olarak eklensin.
5. **Swipe (Tinder) Modu:** `framer-motion` kullanarak tek bir dev `div` (kart) tasarlayın. Kartın ortasında yüksek çözünürlüklü poster ve AI nedeni yazsın. 
   - Sağ/Sol kaydırma işlemi için pan handlers kullanabilir veya basitçe altta devasa iki buton (Sol: "Geç", Sağ: "Listeye Ekle") tasarlayabilirsiniz. Geçilen/Eklenen film `discoverQueue`'dan çıkartılsın ve sıradaki gelsin.

## Aşama 5: Revizyon ve Test
- Olası Tailwind çakışmalarını düzeltin.
- Ekran geçişlerini (Arşiv -> Keşfet) `AnimatePresence` ile pürüzsüz yapın.
- Konsolda gereksiz render/warning bırakmamaya özen gösterin.
