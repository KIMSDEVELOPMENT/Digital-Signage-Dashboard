import kssccLogo from '../../../../common/assets/ksscc-logo.png';
import bgSscc from '../../../../common/assets/bg-sscc.png';
import api from '../../../../common/services/api';

const formatSlug = (val) => {
  if (!val) return '';
  return val.toLowerCase().replace(/[\s/]+/g, '-').replace(/-+/g, '-');
};

const buildPagesFromPlaylist = (fetchedPlaylist, locLabel) => {
  const pages = [];
  if (fetchedPlaylist && fetchedPlaylist.steps) {
    fetchedPlaylist.steps.forEach(step => {
      if (step.departments && step.departments.length > 0) {
        step.departments.forEach(dept => {
          const doctors = dept.doctors || [];
          for (let i = 0; i < doctors.length; i += 3) {
            pages.push({
              stepTitle: step.title,
              duration: step.duration || 10,
              department: dept.name,
              doctors: doctors.slice(i, i + 3),
              locLabel,
            });
          }
        });
      }
    });
  }
  return pages;
};

export const ssccConfig = {
  id: 'sscc',
  displayName: 'KIMS Super Speciality Cancer Centre',

  theme: {
    variant: 'sscc',
    bgImage: bgSscc,
    accentColor: '#fbbd61',
    bgPrimary: '#004d40',
    textPrimary: '#ffffff',
    footerBg: 'rgba(0, 0, 0, 0.4)',
    footerIconColor: '#fbbd61',
    logo: kssccLogo,
    footerNumbers: [
      { label: 'AMBULANCE', number: '0674-7111333 / 7440 070010' },
      { label: 'HELLO KIMS', number: '0674 2304400 / 7111000' },
      { label: '24X7 EMERGENCY', number: '0674 2725228 / 7105354' },
    ],
  },

  /**
   * SSCC-specific builder: fetches both KSS and KCC playlists, merges them into a
   * combined view + individual location view, interleaved with videos.
   * Extracted from DisplayScreen.jsx lines 133–240.
   */
  async buildPages(branch, location) {
    const [resKss, resKcc] = await Promise.all([
      api.get('/display/sscc/kss'),
      api.get('/display/sscc/kcc'),
    ]);

    const kssPlaylist = resKss.data || { branch: 'SSCC', steps: [] };
    const kccPlaylist = resKcc.data || { branch: 'SSCC', steps: [] };

    const playlist = kssPlaylist.branch ? kssPlaylist : kccPlaylist;

    // Phase 1: Build combined KSS + KCC pages (grouped by department)
    const combinedDepts = {};
    const processForCombined = (pl) => {
      if (!pl || !pl.steps) return;
      pl.steps.forEach(step => {
        if (step.departments) {
          step.departments.forEach(dept => {
            if (!combinedDepts[dept.name]) combinedDepts[dept.name] = [];
            combinedDepts[dept.name].push(...(dept.doctors || []));
          });
        }
      });
    };
    processForCombined(kssPlaylist);
    processForCombined(kccPlaylist);

    const combinedPages = [];
    Object.keys(combinedDepts).sort().forEach(deptName => {
      const doctors = combinedDepts[deptName];
      for (let i = 0; i < doctors.length; i += 3) {
        combinedPages.push({
          stepTitle: 'OPD SCHEDULED',
          duration: 10,
          department: deptName,
          doctors: doctors.slice(i, i + 3),
          locLabel: 'combined',
        });
      }
    });

    // Phase 2: Build location-specific pages
    const locParam = formatSlug(location);
    let locationPages;
    if (locParam === 'kss') {
      locationPages = buildPagesFromPlaylist(kssPlaylist, 'kss');
    } else if (locParam === 'kcc') {
      locationPages = buildPagesFromPlaylist(kccPlaylist, 'kcc');
    } else {
      locationPages = [
        ...buildPagesFromPlaylist(kssPlaylist, 'kss'),
        ...buildPagesFromPlaylist(kccPlaylist, 'kcc'),
      ];
    }

    // Phase 3: Scope videos strictly to the screen's location (KSS or KCC)
    let locationVideos = [];
    if (locParam === 'kss') {
      locationVideos = kssPlaylist.videos || [];
    } else if (locParam === 'kcc') {
      locationVideos = kccPlaylist.videos || [];
    } else {
      // Fallback if neither specific location is targeted
      const videoMap = new Map();
      [...(kssPlaylist.videos || []), ...(kccPlaylist.videos || [])].forEach(v => {
        if (v?.url && !videoMap.has(v.url)) {
          videoMap.set(v.url, v);
        }
      });
      locationVideos = Array.from(videoMap.values());
    }

    const allBranchVideos = [...locationVideos].sort(
      (a, b) => (Number(a.playOrder) || 1) - (Number(b.playOrder) || 1)
    );

    // Phase 4: Interleave combined + location pages with banners and videos
    // Sequence:
    // SSCC All Doctors -> Banner 1 -> Video 1 -> Particular KSS/KCC Doctors -> Video 2 (in place of Banner 2) -> Video 3 -> Loop starts from SSCC
    const allPages = [];
    const hasAnyDoctors = combinedPages.length > 0 || locationPages.length > 0;

    const banner1 = { isBanner: true, duration: 10, bannerNumber: 1, bannerType: 'general' };

    if (locParam === 'kcc') {
      // ── KCC Custom Sequence ──────────────────────────────────────────────────
      // SSCC All Doctors -> Banner 1 -> Video 1 -> Video 2 -> KCC Doctors Only -> Loop
      const kccFallbackPage = {
        stepTitle: 'KCC OPD',
        duration: 10,
        department: null,
        doctors: [],
        locLabel: 'kcc',
      };

      if (allBranchVideos.length === 0) {
        if (combinedPages.length > 0) {
          allPages.push(...combinedPages);
        } else if (!hasAnyDoctors) {
          allPages.push({ stepTitle: 'No schedules', duration: 10, department: null, doctors: [] });
        }
        allPages.push(banner1);

        if (locationPages.length > 0) {
          allPages.push(...locationPages);
        } else if (combinedPages.length > 0) {
          allPages.push(kccFallbackPage);
        }
      } else {
        // Step through KCC videos in pairs (Video 1 & Video 2)
        for (let i = 0; i < allBranchVideos.length; i += 2) {
          const v1 = allBranchVideos[i];
          const v2 = allBranchVideos[i + 1];

          // 1. SSCC All Doctors
          if (combinedPages.length > 0) {
            allPages.push(...combinedPages);
          } else if (!hasAnyDoctors && i === 0) {
            allPages.push({ stepTitle: 'No schedules', duration: 10, department: null, doctors: [] });
          }

          // 2. Banner 1
          allPages.push(banner1);

          // 3. Video 1
          if (v1) {
            allPages.push({ isVideo: true, duration: v1.duration, videoUrl: v1.url });
          }

          // 4. Video 2
          if (v2) {
            allPages.push({ isVideo: true, duration: v2.duration, videoUrl: v2.url });
          }

          // 5. KCC Doctors Only (fallback ensures KCC slot is visible even if 0 KCC doctors today)
          if (locationPages.length > 0) {
            allPages.push(...locationPages);
          } else {
            allPages.push(kccFallbackPage);
          }
        }
      }

      console.log('[SSCC-KCC] Sequence:', allPages.map(p => (
        p.isBanner ? 'BANNER' : p.isVideo ? `VIDEO(${p.videoUrl})` : (p.locLabel || 'EMPTY')
      )));
      console.debug('[SSCC-KCC] Playlist built:', {
        combinedPages: combinedPages.length,
        kccPages: locationPages.length,
        kccVideos: allBranchVideos.length,
        totalPages: allPages.length,
      });
    } else {
      // ── KSS Standard Sequence (Unchanged) ────────────────────────────────────
      // SSCC All Doctors -> Banner 1 -> Video 1 -> Particular KSS Doctors -> Video 2 -> Video 3 -> Loop
      if (allBranchVideos.length === 0) {
        if (combinedPages.length > 0) {
          allPages.push(...combinedPages);
        } else if (!hasAnyDoctors) {
          allPages.push({ stepTitle: 'No schedules', duration: 10, department: null, doctors: [] });
        }
        allPages.push(banner1);

        if (locationPages.length > 0) {
          allPages.push(...locationPages);
        }
      } else {
        // Step through videos in groups of 3:
        // Video 1 -> after Banner 1
        // Video 2 -> after Particular Doctors (in place of Banner 2)
        // Video 3 -> after Video 2
        for (let i = 0; i < allBranchVideos.length; i += 3) {
          const v1 = allBranchVideos[i];
          const v2 = allBranchVideos[i + 1];
          const v3 = allBranchVideos[i + 2];

          // Slot 1: SSCC All Doctors -> Banner 1 -> Video 1
          if (combinedPages.length > 0) {
            allPages.push(...combinedPages);
          } else if (!hasAnyDoctors && i === 0) {
            allPages.push({ stepTitle: 'No schedules', duration: 10, department: null, doctors: [] });
          }
          allPages.push(banner1);
          if (v1) {
            allPages.push({ isVideo: true, duration: v1.duration, videoUrl: v1.url });
          }

          // Slot 2: Particular KSS/KCC Doctors -> Video 2 (in place of Banner 2) -> Video 3
          if (locationPages.length > 0) {
            allPages.push(...locationPages);
          }
          if (v2) {
            allPages.push({ isVideo: true, duration: v2.duration, videoUrl: v2.url });
          }
          if (v3) {
            allPages.push({ isVideo: true, duration: v3.duration, videoUrl: v3.url });
          }
        }
      }
    }

    return { pages: allPages, playlist };
  },
};
