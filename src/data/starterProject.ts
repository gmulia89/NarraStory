import type { VNProject } from '../types/vn';

export const BUILTIN_ASSETS = {
  bgStationSunset: '/src/assets/images/bg_station_sunset_1796625872678.jpg',
  bgCafeRainy: '/src/assets/images/bg_cafe_rainy_1796625873710.jpg',
  bgRooftopNight: '/src/assets/images/bg_rooftop_night_1796625874099.jpg',
  charNadia: '/src/assets/images/char_nadia_1796625875586.jpg',
  charRaka: '/src/assets/images/char_raka_1796625875974.jpg',
  charSinta: '/src/assets/images/char_sinta_1796625876948.jpg',
} as const;

export function createStarterProject(): VNProject {
  return {
    id: 'proj-senja-stasiun-kerta',
    title: 'Senja di Stasiun Kerta',
    subtitle: 'Sebuah buku catatan tua, kereta terakhir, dan pilihan di penghujung senja.',
    author: 'Narra Story',
    coverBackgroundId: 'bg-station',
    startSceneId: 'scene-peron-senja',
    updatedAt: new Date().toISOString(),
    characters: [
      {
        id: 'char-nadia',
        name: 'Nadia',
        role: 'Ilustrator lepas yang gemar mengumpulkan benda antik',
        color: '#E8B86D',
        imageUrl: BUILTIN_ASSETS.charNadia,
        spriteMode: 'cutout',
      },
      {
        id: 'char-raka',
        name: 'Raka',
        role: 'Peneliti arsip kota yang tenang dan teliti',
        color: '#73C29B',
        imageUrl: BUILTIN_ASSETS.charRaka,
        spriteMode: 'cutout',
      },
      {
        id: 'char-sinta',
        name: 'Sinta',
        role: 'Fotografer malam sekaligus sahabat lama Nadia',
        color: '#E57A6E',
        imageUrl: BUILTIN_ASSETS.charSinta,
        spriteMode: 'cutout',
      },
    ],
    backgrounds: [
      {
        id: 'bg-station',
        name: 'Peron Stasiun Senja',
        locationNote: 'Stasiun Kerta, jalur 2 pukul 17.45',
        imageUrl: BUILTIN_ASSETS.bgStationSunset,
        defaultFilter: 'none',
      },
      {
        id: 'bg-cafe',
        name: 'Kafe Buku Hujan',
        locationNote: 'Kedai Aksara di seberang stasiun',
        imageUrl: BUILTIN_ASSETS.bgCafeRainy,
        defaultFilter: 'none',
      },
      {
        id: 'bg-rooftop',
        name: 'Teras Atap Malam',
        locationNote: 'Menara pandang di tepi sungai kota',
        imageUrl: BUILTIN_ASSETS.bgRooftopNight,
        defaultFilter: 'none',
      },
    ],
    scenes: [
      {
        id: 'scene-peron-senja',
        title: 'Babak 1: Peron Jalur Dua',
        backgroundId: 'bg-station',
        backgroundFilter: 'none',
        transition: 'fade',
        nextSceneId: null,
        lines: [
          {
            id: 'line-1-1',
            speakerId: null,
            text: 'Cahaya jingga menyapu lantai kayu Stasiun Kerta. Angin sore membawa aroma hujan yang belum sempat turun, sementara papan jadwal mulai berkedip pelan.',
            stageCharacters: [],
            effect: 'none',
          },
          {
            id: 'line-1-2',
            speakerId: 'char-nadia',
            text: 'Kereta menuju barat baru berangkat dua puluh menit lagi... Untung aku belum terlambat.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'center', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-1-3',
            speakerId: null,
            text: 'Langkah kaki terdengar mendekat dari ujung peron. Seseorang berkacamata berhenti tepat di depan bangku kayu sambil memeluk sebuah buku catatan bersampul kulit.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'normal' },
              { characterId: 'char-raka', position: 'right', expression: 'serius' },
            ],
            effect: 'none',
          },
          {
            id: 'line-1-4',
            speakerId: 'char-raka',
            text: 'Permisi. Apa kamu yang tadi duduk di bangku dekat loket? Buku catatan ini tertinggal bersama gantungan kunci berbentuk kompas kecil.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'terkejut' },
              { characterId: 'char-raka', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-1-5',
            speakerId: 'char-nadia',
            text: 'Tunggu—gantungan kunci itu bukan punyaku, tapi simbol di sampul bukunya persis seperti sketsa menara tua yang dicari Sinta sejak bulan lalu!',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'terkejut' },
              { characterId: 'char-raka', position: 'right', expression: 'serius' },
            ],
            effect: 'shake',
          },
          {
            id: 'line-1-6',
            speakerId: 'char-raka',
            text: 'Menarik. Di halaman pertama ada catatan waktu pukul tujuh malam dan sebuah amplop tersegel. Hujan mulai turun—mau kita periksa di tempat yang lebih teduh?',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'serius' },
              { characterId: 'char-raka', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
        ],
        choices: [
          {
            id: 'choice-1-a',
            label: 'Ajak Raka berteduh di Kafe Buku Aksara di seberang stasiun',
            targetSceneId: 'scene-kafe-hujan',
          },
          {
            id: 'choice-1-b',
            label: 'Hubungi Sinta dan langsung menuju Teras Atap di tepi sungai',
            targetSceneId: 'scene-teras-malam',
          },
        ],
      },
      {
        id: 'scene-kafe-hujan',
        title: 'Babak 2A: Hujan di Kafe Aksara',
        backgroundId: 'bg-cafe',
        backgroundFilter: 'none',
        transition: 'fade',
        nextSceneId: null,
        lines: [
          {
            id: 'line-2a-1',
            speakerId: null,
            text: 'Lonceng pintu berdenting lembut. Di luar jendela kaca yang melengkung, rintik hujan memantulkan cahaya lampu jalan seperti bintang yang jatuh ke aspal.',
            stageCharacters: [],
            effect: 'none',
          },
          {
            id: 'line-2a-2',
            speakerId: 'char-raka',
            text: 'Lihat bagian pinggir peta ini. Ada koordinat teras observasi lama dan tulisan tangan: "Bagi siapa pun yang masih mengingat jalur kereta malam 1984."',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'serius' },
              { characterId: 'char-raka', position: 'right', expression: 'serius' },
            ],
            effect: 'none',
          },
          {
            id: 'line-2a-3',
            speakerId: 'char-sinta',
            text: 'Nadia! Aku sudah menduga kamu pasti mampir ke sini begitu hujan turun. Hei—itu buku catatan yang diceritakan penjaga arsip tempo hari, kan?',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-sinta', position: 'center', expression: 'senang' },
              { characterId: 'char-raka', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-2a-4',
            speakerId: 'char-nadia',
            text: 'Sinta, tepat waktu! Raka menemukannya di peron dua. Di dalamnya masih ada amplop tersegel yang belum pernah dibuka.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-sinta', position: 'center', expression: 'terkejut' },
              { characterId: 'char-raka', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-2a-5',
            speakerId: 'char-sinta',
            text: 'Hujannya mulai reda. Sekarang keputusan ada di tanganmu, Nadia—kita buka amplop itu di atas teras malam ini, atau kita titipkan ke arsip kota besok pagi?',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'serius' },
              { characterId: 'char-sinta', position: 'center', expression: 'serius' },
              { characterId: 'char-raka', position: 'right', expression: 'serius' },
            ],
            effect: 'none',
          },
        ],
        choices: [
          {
            id: 'choice-2a-1',
            label: 'Buka amplop tersegel di Teras Atap malam ini juga',
            targetSceneId: 'scene-akhir-rahasia',
          },
          {
            id: 'choice-2a-2',
            label: 'Jaga segelnya dan serahkan ke arsip stasiun besok pagi',
            targetSceneId: 'scene-akhir-persahabatan',
          },
        ],
      },
      {
        id: 'scene-teras-malam',
        title: 'Babak 2B: Angin Malam di Teras',
        backgroundId: 'bg-rooftop',
        backgroundFilter: 'none',
        transition: 'fade',
        nextSceneId: null,
        lines: [
          {
            id: 'line-2b-1',
            speakerId: null,
            text: 'Langit kota sudah bersih ketika mereka tiba di teras atas. Bulan sabit menggantung jernih di atas kelokan sungai yang berkilau oleh lampu kota.',
            stageCharacters: [],
            effect: 'none',
          },
          {
            id: 'line-2b-2',
            speakerId: 'char-sinta',
            text: 'Sudah lama aku memotret sungai dari sini, tapi baru kali ini ada yang membawa buku catatan asli milik arsitek Stasiun Kerta!',
            stageCharacters: [
              { characterId: 'char-sinta', position: 'left', expression: 'senang' },
              { characterId: 'char-nadia', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-2b-3',
            speakerId: 'char-raka',
            text: 'Menurut catatan yang kuteliti, sang arsitek menuliskan satu pesan terakhir di dalam amplop tersegel untuk generasi berikutnya yang menjaga stasiun tua ini.',
            stageCharacters: [
              { characterId: 'char-sinta', position: 'left', expression: 'serius' },
              { characterId: 'char-nadia', position: 'center', expression: 'serius' },
              { characterId: 'char-raka', position: 'right', expression: 'normal' },
            ],
            effect: 'none',
          },
          {
            id: 'line-2b-4',
            speakerId: 'char-nadia',
            text: 'Pagar besi di depan kita persis seperti gambar di halaman terakhir buku ini... Apa kita benar-benar boleh membuka amplopnya sekarang?',
            stageCharacters: [
              { characterId: 'char-sinta', position: 'left', expression: 'normal' },
              { characterId: 'char-nadia', position: 'center', expression: 'terkejut' },
              { characterId: 'char-raka', position: 'right', expression: 'serius' },
            ],
            effect: 'none',
          },
        ],
        choices: [
          {
            id: 'choice-2b-1',
            label: 'Buka segel lilin dan baca pesan terakhir di bawah bulan sabit',
            targetSceneId: 'scene-akhir-rahasia',
          },
          {
            id: 'choice-2b-2',
            label: 'Simpan pesan itu untuk upacara peringatan stasiun besok pagi',
            targetSceneId: 'scene-akhir-persahabatan',
          },
        ],
      },
      {
        id: 'scene-akhir-rahasia',
        title: 'Akhir 1: Peta Bintang Stasiun Kerta',
        backgroundId: 'bg-rooftop',
        backgroundFilter: 'none',
        transition: 'fade',
        nextSceneId: null,
        isEnding: true,
        endingTitle: 'Akhir 1 — Peta Bintang Stasiun Kerta',
        lines: [
          {
            id: 'line-3a-1',
            speakerId: null,
            text: 'Segel lilin terbuka dengan bunyi retak tipis. Di dalamnya terselip selembar kertas kalkir biru berisi denah rasi bintang yang sejajar tepat dengan jalur rel Stasiun Kerta.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'center', expression: 'terkejut' },
            ],
            effect: 'none',
          },
          {
            id: 'line-3a-2',
            speakerId: 'char-raka',
            text: '"Stasiun ini dibangun menghadap sungai agar setiap penumpang yang pulang larut malam selalu disambut cahaya air dan langit terbuka." Indah sekali.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-raka', position: 'right', expression: 'senang' },
            ],
            effect: 'none',
          },
          {
            id: 'line-3a-3',
            speakerId: 'char-sinta',
            text: 'Klik! Foto pertama dari proyek dokumenter kita resmi diambil malam ini. Nadia, Raka—siap memulai cerita baru dari peta bintang ini?',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-sinta', position: 'center', expression: 'senang' },
              { characterId: 'char-raka', position: 'right', expression: 'senang' },
            ],
            effect: 'none',
          },
          {
            id: 'line-3a-4',
            speakerId: null,
            text: 'Di bawah langit malam yang tenang, sebuah buku catatan yang sempat hilang justru mempertemukan tiga orang untuk menjaga ingatan kota mereka.',
            stageCharacters: [],
            effect: 'none',
          },
        ],
        choices: [],
      },
      {
        id: 'scene-akhir-persahabatan',
        title: 'Akhir 2: Langkah Baru di Peron Kerta',
        backgroundId: 'bg-station',
        backgroundFilter: 'warm',
        transition: 'fade',
        nextSceneId: null,
        isEnding: true,
        endingTitle: 'Akhir 2 — Langkah Baru di Peron Kerta',
        lines: [
          {
            id: 'line-3b-1',
            speakerId: null,
            text: 'Keesokan sorenya, mereka kembali berkumpul di peron dua setelah menyerahkan buku catatan itu ke ruang arsip. Penjaga stasiun menyambut mereka dengan senyum hangat.',
            stageCharacters: [],
            effect: 'none',
          },
          {
            id: 'line-3b-2',
            speakerId: 'char-nadia',
            text: 'Rasanya melegakan melihat buku itu akhirnya kembali ke tempat seharusnya—dan dipajang untuk semua pengunjung stasiun.',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-raka', position: 'right', expression: 'senang' },
            ],
            effect: 'none',
          },
          {
            id: 'line-3b-3',
            speakerId: 'char-sinta',
            text: 'Dan yang paling penting, sekarang kita punya alasan tetap untuk bertemu setiap senja di Kafe Aksara. Kereta datang—sampai jumpa minggu depan!',
            stageCharacters: [
              { characterId: 'char-nadia', position: 'left', expression: 'senang' },
              { characterId: 'char-sinta', position: 'center', expression: 'senang' },
              { characterId: 'char-raka', position: 'right', expression: 'senang' },
            ],
            effect: 'none',
          },
        ],
        choices: [],
      },
    ],
  };
}
