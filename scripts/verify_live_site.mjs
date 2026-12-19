async function verify() {
  try {
    const res = await fetch('https://app.joypeoplehr.com');
    console.log('Live App Status Code:', res.status, res.statusText);
    const html = await res.text();
    console.log('Page Title / Content Check:', html.includes('Joy PeopleHR') ? 'Joy PeopleHR verified online' : 'HTML received');
  } catch (e) {
    console.error('Fetch error:', e);
  }
}

verify();
