import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/shared/utils/crypto';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Ceylonix Drive database...');

  // 1. Optional environment-driven initial Super Admin
  const adminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;
  const adminName = process.env.INITIAL_ADMIN_NAME || 'Ceylonix Super Admin';

  if (adminEmail && adminPassword) {
    const passwordHash = await hashPassword(adminPassword);
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        fullName: adminName,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
      create: {
        fullName: adminName,
        email: adminEmail,
        passwordHash,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    });
    console.log(`Initial SUPER_ADMIN provisioned: ${adminEmail}`);
  } else {
    console.log(
      'Skipping initial admin creation (set INITIAL_ADMIN_EMAIL & INITIAL_ADMIN_PASSWORD in .env, or run `pnpm run admin:create`).'
    );
  }

  // 2. Vehicle Categories
  const vehicleCategoriesData = [
    {
      name: 'Executive Sedan',
      slug: 'executive-sedan',
      description:
        'Air-conditioned private executive sedan suited for couples, solo travelers, and airport transfers.',
      passengerCapacity: 3,
      luggageCapacity: 2,
      features: ['Dual-Zone A/C', 'Bottled Water', 'Wi-Fi Hotspot', 'Flight Tracking'],
      displayOrder: 1,
    },
    {
      name: 'Luxury SUV',
      slug: 'luxury-suv',
      description:
        'Elevated SUV comfort ideal for hill-country climbs, tea estates, and scenic national park approaches.',
      passengerCapacity: 4,
      luggageCapacity: 4,
      features: ['All-Terrain Comfort', 'Dual-Zone A/C', 'USB Charging', 'Extra Legroom'],
      displayOrder: 2,
    },
    {
      name: 'Tourist Mini-Van',
      slug: 'tourist-mini-van',
      description:
        'Spacious high-roof private KDH tour van tailored for families and small groups with generous luggage space.',
      passengerCapacity: 7,
      luggageCapacity: 7,
      features: ['Reclining Captain Seats', 'Full Cabin A/C', 'Large Luggage Bay', 'Child Seat Ready'],
      displayOrder: 3,
    },
    {
      name: 'Executive Coach',
      slug: 'executive-coach',
      description:
        'Chauffeured luxury group coach designed for multi-family expeditions and corporate delegations.',
      passengerCapacity: 15,
      luggageCapacity: 15,
      features: ['PA System', 'Overhead Storage', 'Dedicated Tour Chauffeur', 'Cooler Box'],
      displayOrder: 4,
    },
  ];

  const categoryIds: string[] = [];
  for (const cat of vehicleCategoriesData) {
    const saved = await prisma.vehicleCategory.upsert({
      where: { slug: cat.slug },
      update: cat,
      create: cat,
    });
    categoryIds.push(saved.id);
  }
  console.log(`Upserted ${categoryIds.length} vehicle categories.`);

  // 3. Initial BIA Airport Transfer Routes (no invented prices or unverified distances/durations)
  const transferRoutesData = [
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Colombo City',
      slug: 'bia-to-colombo-city',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Colombo City Hotels & Residences (Colombo 01–15)',
      routeDescription:
        'Direct expressway chauffeur meet-and-greet service from BIA arrival terminal to your Colombo accommodation.',
      highway: 'E03 Colombo–Katunayake Expressway',
      displayOrder: 1,
      popular: true,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Negombo',
      slug: 'bia-to-negombo',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Negombo Beach & Lagoon Resorts',
      routeDescription:
        'Seamless coastal arrival transfer from Katunayake Airport directly to Negombo beachfront resorts.',
      highway: null,
      displayOrder: 2,
      popular: true,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Galle & Unawatuna',
      slug: 'bia-to-galle-unawatuna',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Galle Fort, Unawatuna & Thalpe',
      routeDescription:
        'Private expressway transfer along the Southern Expressway corridor direct to UNESCO Galle Fort and Unawatuna.',
      highway: 'E03 & E01 Southern Expressway',
      displayOrder: 3,
      popular: true,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Kandy',
      slug: 'bia-to-kandy',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Kandy City & Peradeniya',
      routeDescription:
        'Comfortable chauffeur transfer climbing into Sri Lanka’s cultural capital with optional scenic rest stops.',
      highway: null,
      displayOrder: 4,
      popular: true,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Sigiriya & Dambulla',
      slug: 'bia-to-sigiriya-dambulla',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Sigiriya, Habarana & Dambulla Cultural Triangle',
      routeDescription:
        'Private transfer straight into the Cultural Triangle via Kurunegala and Dambulla.',
      highway: null,
      displayOrder: 5,
      popular: false,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Ella',
      slug: 'bia-to-ella',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Ella Town & Bandarawela Hills',
      routeDescription:
        'Long-distance executive hill-country transfer customized with comfortable refreshment breaks.',
      highway: null,
      displayOrder: 6,
      popular: false,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Mirissa & Weligama',
      slug: 'bia-to-mirissa-weligama',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Weligama Bay, Mirissa & Ahangama',
      routeDescription:
        'Direct Southern Expressway chauffeured arrival transfer to Sri Lanka’s southern surfing and whale-watching coast.',
      highway: 'E03 & E01 Southern Expressway',
      displayOrder: 7,
      popular: false,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Bentota & Beruwala',
      slug: 'bia-to-bentota-beruwala',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Bentota, Beruwala & Induruwa Resorts',
      routeDescription:
        'Relaxed private expressway transfer to golden southwest coast resorts.',
      highway: 'E03 & E01 Southern Expressway',
      displayOrder: 8,
      popular: false,
    },
    {
      title: 'Bandaranaike Intl. Airport (BIA) to Yala / Tissamaharama',
      slug: 'bia-to-yala-tissamaharama',
      pickupLocation: 'Bandaranaike International Airport (CMB), Katunayake',
      dropoffLocation: 'Tissamaharama & Yala Safari Lodges',
      routeDescription:
        'Expressway-assisted private transfer to Yala National Park gateway lodges.',
      highway: 'E03 & E01 Southern Expressway Extension',
      displayOrder: 9,
      popular: false,
    },
  ];

  const routeIds: string[] = [];
  for (const route of transferRoutesData) {
    const savedRoute = await prisma.transferRoute.upsert({
      where: { slug: route.slug },
      update: {
        ...route,
        distanceKm: null,
        estimatedDuration: null,
        pricingType: 'CUSTOM_QUOTE_ONLY',
        published: true,
      },
      create: {
        ...route,
        distanceKm: null,
        estimatedDuration: null,
        pricingType: 'CUSTOM_QUOTE_ONLY',
        published: true,
      },
    });
    routeIds.push(savedRoute.id);
  }

  const routeVehicleRows = routeIds.flatMap((routeId) =>
    categoryIds.map((vehicleCategoryId) => ({
      routeId,
      vehicleCategoryId,
    }))
  );

  await prisma.transferRouteVehicle.createMany({
    data: routeVehicleRows,
    skipDuplicates: true,
  });

  const transferPricingRows = routeIds.flatMap((routeId) =>
    categoryIds.map((vehicleCategoryId) => ({
      routeId,
      vehicleCategoryId,
      pricingType: 'CUSTOM_QUOTE_ONLY' as const,
      currency: 'USD' as const,
      amountMinor: null,
      notes: 'Custom quote confirmed by dispatch based on arrival time and vehicle class.',
    }))
  );

  await prisma.transferPricing.createMany({
    data: transferPricingRows,
    skipDuplicates: true,
  });

  await prisma.transferPricing.updateMany({
    where: {
      routeId: { in: routeIds },
      vehicleCategoryId: { in: categoryIds },
      currency: 'USD',
    },
    data: {
      pricingType: 'CUSTOM_QUOTE_ONLY',
      amountMinor: null,
    },
  });
  console.log(`Upserted ${transferRoutesData.length} initial BIA transfer routes (CUSTOM_QUOTE_ONLY).`);

  // 4. Core Sri Lanka Destinations
  const destinationsData = [
    {
      name: 'Sigiriya',
      slug: 'sigiriya',
      region: 'Cultural Triangle',
      shortDescription:
        'Ancient 5th-century sky citadel rising dramatically above royal water gardens and lush jungle.',
      description:
        'Recognized as a UNESCO World Heritage treasure, Sigiriya Lion Rock combines extraordinary hydraulic gardens, centuries-old frescoes, and panoramic summit views across Matale.',
      attractions: ['Sigiriya Lion Rock Fortress', 'Pidurangala Sunrise', 'Minneriya Safari'],
      bestTimeToVisit: 'January to April & June to September',
      published: true,
      displayOrder: 1,
    },
    {
      name: 'Kandy',
      slug: 'kandy',
      region: 'Central Highlands',
      shortDescription:
        'Sri Lanka’s sacred royal capital nestled beside serene Kandy Lake and misty emerald hills.',
      description:
        'Home to the revered Temple of the Sacred Tooth Relic, Royal Botanical Gardens at Peradeniya, and traditional Kandyan cultural heritage.',
      attractions: ['Temple of the Sacred Tooth Relic', 'Peradeniya Botanical Gardens', 'Kandy Lake'],
      bestTimeToVisit: 'December to April',
      published: true,
      displayOrder: 2,
    },
    {
      name: 'Ella',
      slug: 'ella',
      region: 'Uva Highlands',
      shortDescription:
        'Breezy mountain village famed for emerald tea valleys, the Nine Arch Bridge, and panoramic hikes.',
      description:
        'Surrounded by cloud-draped peaks, tea plantations, and waterfalls, Ella offers scenic rail crossings, Little Adam’s Peak, and artisanal tea estates.',
      attractions: ['Nine Arch Bridge', 'Little Adam’s Peak', 'Ravana Falls'],
      bestTimeToVisit: 'January to May',
      published: true,
      displayOrder: 3,
    },
    {
      name: 'Galle Fort',
      slug: 'galle-fort',
      region: 'Southern Coast',
      shortDescription:
        'Living 17th-century coastal fortress lined with boutique cafes, Rampart walks, and Indian Ocean views.',
      description:
        'A harmonious blend of Dutch-colonial ramparts, maritime heritage museums, and boutique craftsmanship overlooking the southern sea.',
      attractions: ['Galle Lighthouse', 'Sunset Rampart Walk', 'Flag Rock Bastion'],
      bestTimeToVisit: 'December to April',
      published: true,
      displayOrder: 4,
    },
    {
      name: 'Yala National Park',
      slug: 'yala',
      region: 'Southeast Wilderness',
      shortDescription:
        'Sri Lanka’s premier wildlife sanctuary celebrated for leopards, sloth bears, and coastal elephants.',
      description:
        'Spanning monsoon forest, freshwater lagoons, and coastal dunes, Yala offers unforgettable sunrise and afternoon 4x4 safari drives.',
      attractions: ['Leopard Tracking Safari', 'Yala Block 1 Lagoons', 'Asian Elephants'],
      bestTimeToVisit: 'February to July',
      published: true,
      displayOrder: 5,
    },
    {
      name: 'Mirissa',
      slug: 'mirissa',
      region: 'Southern Coast',
      shortDescription:
        'Crescent-shaped tropical bay prized for palm-fringed sunsets, whale watching, and relaxed beaches.',
      description:
        'From Coconut Tree Hill sunrises to seasonal blue whale expeditions and beachfront dining, Mirissa anchors Sri Lanka’s southern coast.',
      attractions: ['Coconut Tree Hill', 'Whale Watching Season', 'Secret Beach'],
      bestTimeToVisit: 'November to April',
      published: true,
      displayOrder: 6,
    },
  ];

  for (const dest of destinationsData) {
    await prisma.destination.upsert({
      where: { slug: dest.slug },
      update: dest,
      create: dest,
    });
  }
  console.log(`Upserted ${destinationsData.length} destinations.`);

  // 5. Public Site Settings & FAQs
  const settingsData: { key: string; value: Prisma.InputJsonValue }[] = [
    {
      key: 'brand',
      value: {
        name: 'CEYLONIX DRIVE',
        tagline: 'SRI LANKA TOURS',
        timezone: 'Asia/Colombo',
      },
    },
    {
      key: 'contact',
      value: {
        email: 'concierge@ceylonixdrive.com',
        whatsappNumber: '94771234567',
        officeLocation: 'Colombo & Katunayake (BIA), Sri Lanka',
        supportHours: '24/7 Chauffeur Dispatch & Flight Monitoring',
      },
    },
    {
      key: 'trustBadges',
      value: [
        'SLTDA Registered Operations',
        '24/7 Flight Tracking at BIA',
        'Bilingual Chauffeur-Guides',
        'Transparent Personalized Quotations',
      ],
    },
  ];

  for (const setting of settingsData) {
    await prisma.siteSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value },
      create: setting,
    });
  }

  const existingFaqCount = await prisma.fAQ.count();
  if (existingFaqCount === 0) {
    await prisma.fAQ.createMany({
      data: [
        {
          category: 'Airport Transfers',
          question: 'Does my chauffeur monitor delayed flights at Bandaranaike International Airport (BIA)?',
          answer:
            'Yes. Every airport pickup request includes real-time flight tracking so your chauffeur adjusts automatically for early or delayed arrivals.',
          published: true,
          sortOrder: 1,
        },
        {
          category: 'Quotations & Pricing',
          question: 'How do personalized tour quotations work?',
          answer:
            'Submit your preferred route, dates, and travel style. Our Colombo operations team prepares an itemized transparent quotation tailored to your itinerary, which you can review and accept online via a private link.',
          published: true,
          sortOrder: 2,
        },
        {
          category: 'Custom Tours',
          question: 'Can I customize a multi-day itinerary with my own pace and hotels?',
          answer:
            'Yes. Use our Custom Tour Builder to select destinations, travel pace, vehicle class, and accommodation preference, and we will craft a bespoke day-by-day plan.',
          published: true,
          sortOrder: 3,
        },
      ],
    });
  }

  console.log('Seed completed cleanly.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
