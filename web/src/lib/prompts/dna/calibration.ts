/**
 * DNA kalibrasyon kütüphanesi.
 *
 * Amaç: Gemini'ye "max 3 etiket zorunlu", "etkileyici=7-10" gibi prompt kısıtları
 * verdiğimizde model her filme yüksek puan basıyordu (Marvel'a visuality 9 vs).
 * Burada **ortalama film=5**, **referans noktaları sabit**, **etiketler opsiyonel**.
 *
 * Kullanım: Movies + Series analyze-dna route'larından import edilir.
 */

export const PROMPT_VERSION = "dna-v2-2026-05";

/** Numerik eksenlerin kalibrasyon çıpaları — her biri için 3 referans nokta. */
export const DNA_ANCHORS = `KALİBRASYON ÇIPALARI (mutlak referans, tüm filmler/diziler bu skala):
- pacing (tempo): Tarkovsky/Stalker=1, Wes Anderson=4, Inception=7, John Wick=9, Mad Max Fury Road=10
- mood (duygusal ton: karanlık→aydınlık): Requiem for a Dream=1, Whiplash=3, Eternal Sunshine=5, La La Land=7, Paddington=9
- complexity (anlatı katmanı): Fast & Furious=2, Marvel ortalama=4, Inception=9, Memento=10, Mulholland Drive=10
- visuality (sinematografi yoğunluğu): Sıradan TV filmi=2, Marvel ortalama=5, Dune=8, Blade Runner 2049/Roma/Tree of Life=10

ÖNEMLİ: Ortalama ticari film için **tüm eksenler 4-6 arası** olmalı. 8+ veya 2- sadece gerçekten ekstrem filmler için.`;

/** Etiket alanları için kurallar — "max 3" hatasını kıran versiyon. */
export const DNA_TAG_RULES = `ETİKET KURALLARI (atmosphere / themes / cinematography):
- Her alan **max 3 etiket**, ama ZORUNLU DEĞİL. Emin değilsen 1-2 ver, hatta boş bırak.
- "Drama", "Gerilim", "Aksiyon", "Aşk", "Aile" gibi YAYGIN kelimeler YAZMA — bunlar her şeye uyar, sinyal değer.
- Sadece **özgün ve ayırt edici** etiketler ver: "Klaustrofobik", "Sıfır Yerçekimi Sahneleri", "Tutku Travması", "Cyberpunk Estetiği" vb.
- Her etiket 1-3 kelime, Türkçe (özel terimler dışında).`;

/**
 * Few-shot örnekler — film için.
 * Manuel kürasyondan çıkmış kalibre DNA'lar.
 */
export const MOVIES_FEW_SHOT = `KALİBRE ÖRNEKLER (bu filmlerin DNA'sı doğru — model çıktın bu standarda uymalı):

Film: "Inception" (2010), Yönetmen: Christopher Nolan, Tür: Sci-Fi/Heist
DNA: {"pacing":7,"mood":4,"complexity":9,"visuality":9,"atmosphere":["Dünya İçinde Dünya"],"themes":["Bilinçaltı","Gerçeklik Sorgusu"],"cinematography":["Sıfır Yerçekimi Sahneleri","Pratik Efektler"]}

Film: "Whiplash" (2014), Yönetmen: Damien Chazelle, Tür: Drama/Music
DNA: {"pacing":8,"mood":3,"complexity":6,"visuality":7,"atmosphere":["Klaustrofobik"],"themes":["Tutku Travması","Mentörlük Karanlığı"],"cinematography":["Yakın Plan Yüzler","Müzikal Montaj"]}

Film: "La La Land" (2016), Yönetmen: Damien Chazelle, Tür: Musical/Romance
DNA: {"pacing":6,"mood":7,"complexity":5,"visuality":9,"atmosphere":["Nostaljik Romantizm"],"themes":["Hayaller vs Aşk"],"cinematography":["Tek Plan Dans","CinemaScope Renkler"]}

Film: "John Wick" (2014), Yönetmen: Chad Stahelski, Tür: Action
DNA: {"pacing":9,"mood":3,"complexity":3,"visuality":8,"atmosphere":["Stilize Yeraltı"],"themes":["İntikam Ritüeli"],"cinematography":["Uzun Plan Aksiyon","Neon Palet"]}

Film: "Marvel Avengers (ortalama)", Yönetmen: Joss Whedon vb, Tür: Superhero
DNA: {"pacing":7,"mood":6,"complexity":4,"visuality":5,"atmosphere":[],"themes":["Kahramanlık"],"cinematography":["CGI Set Parça"]}

Dikkat: Marvel'a visuality 5 verdik (atılım yok, ticari standart). Inception'a complexity 9 verdik (gerçekten katmanlı). Etiketleri AZ tuttuk — sadece özgün olanları.`;

/**
 * Few-shot örnekler — dizi için.
 */
export const SERIES_FEW_SHOT = `KALİBRE ÖRNEKLER (bu dizilerin DNA'sı doğru — model çıktın bu standarda uymalı):

Dizi: "Breaking Bad" (2008), Yaratıcı: Vince Gilligan, Tür: Crime Drama
DNA: {"pacing":6,"mood":2,"complexity":8,"visuality":7,"atmosphere":["Çöl Noir"],"themes":["Ahlaki Çöküş","Aile Riski"],"cinematography":["Geniş Çöl Çerçeveleri","Subjektif POV"]}

Dizi: "Atlanta" (2016), Yaratıcı: Donald Glover, Tür: Comedy Drama
DNA: {"pacing":4,"mood":5,"complexity":8,"visuality":7,"atmosphere":["Sürreal Gündelik"],"themes":["Kimlik Politikası","Sınıf Gözlemi"],"cinematography":["Uzun Sessiz Planlar"]}

Dizi: "Arcane" (2021), Yaratıcı: Riot, Tür: Animation/Fantasy
DNA: {"pacing":7,"mood":4,"complexity":7,"visuality":10,"atmosphere":["Steampunk Distopya"],"themes":["Sınıf Çatışması","Kardeşlik"],"cinematography":["Karma Animasyon Stili","El Boyaması Doku"]}

Dizi: "Friends" (1994), Yaratıcı: Crane/Kauffman, Tür: Sitcom
DNA: {"pacing":6,"mood":8,"complexity":2,"visuality":3,"atmosphere":[],"themes":["Şehirde Arkadaşlık"],"cinematography":["Multi-Cam Stüdyo"]}

Dikkat: Friends'e visuality 3 verdik (multi-cam stüdyo, sıradan). Arcane'e visuality 10 verdik (gerçekten yenilikçi). Atlanta'ya complexity 8 verdik (anlatım yapısı sürreal). Etiketleri AZ tuttuk.`;
