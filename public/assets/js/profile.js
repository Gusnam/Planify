console.log("🔥 PROFILE.JS IS RUNNING!");

// Run once the form exists, whether or not DOMContentLoaded has already fired
// (a defer script can execute after the event on a fast reload).
let profileHydrated = false;

function applyUniversityProfileLocks(profileForm, user) {
    if (!profileForm || !user) {
        return;
    }

    const isUniversityAccount =
        user.registration_type === 'university';
    const savedUniversity = user.university || '';
    // An account is only frozen once it actually carries a university —
    // a university sign-up that never picked one must stay editable so
    // the profile can be completed (the server allows that one save).
    const frozen = isUniversityAccount && !!savedUniversity;

    const emailField = profileForm.elements.namedItem('email');

    if (emailField) {
        emailField.readOnly = frozen;
    }

    // The University field is part of the profile for every account:
    // normal accounts see it filled from their row (and may change it),
    // frozen university accounts see it locked to the registered choice.
    const universityField = profileForm.elements.namedItem('university');

    if (universityField) {
        const universityLabel = universityField.closest('label');

        if (universityLabel) {
            universityLabel.hidden = false;
        }

        if (savedUniversity) {
            // Check whether the university already exists
            const universityExists = Array.from(
                universityField.options
            ).some(option => option.value === savedUniversity);

            // Add unsupported university if necessary
            if (!universityExists) {
                const option = document.createElement('option');
                option.value = savedUniversity;
                option.textContent = savedUniversity;
                universityField.appendChild(option);
            }

            universityField.value = savedUniversity;
        } else {
            universityField.value = '';
        }

        universityField.disabled = frozen;
    }
}

window.planifyApplyUniversityProfileLocks = applyUniversityProfileLocks;

async function hydrateProfileForm() {
    if (profileHydrated) {
        return;
    }
    profileHydrated = true;

    const profileForm = document.getElementById('settings-form');

    if (!profileForm) {
        console.error('Profile form not found!');
        return;
    }

    try {
        const response = await fetch('../controllers/UserController.php');
        const data = await response.json();

        console.log('Profile API response:', data);

        // Visitors are not signed in yet — there is nothing to hydrate.
        if (response.status === 401) {
            return;
        }

        if (!response.ok || !data.success) {
            console.error('Profile loading failed:', data.message);
            return;
        }

        const user = data.user;

        applyUniversityProfileLocks(profileForm, user);

        // Populate profile fields
        const fields = {
            first_name: user.first_name,
            last_name: user.last_name,
            username: user.username,
            email: user.email
        };

        Object.entries(fields).forEach(([name, value]) => {
            const field = profileForm.elements.namedItem(name);

            if (field && value !== null && value !== undefined) {
                field.value = value;
            }
        });

        console.log('✅ Profile fields populated successfully!');

    } catch (error) {
        console.error('Error loading profile:', error);
    }

    // Saving is handled by planify.js: it posts this same form to
    // controllers/UserController.php and refreshes the page state
    // (sidebar identity, banner, role) from the response.
}

// planify.js resolves the session first — only signed-in visitors have
// a profile to hydrate, and guests must not trigger a 401.
// planify.js resolves the session first — only signed-in visitors have
// a profile to hydrate, and guests must not trigger a 401.
function waitForSessionAuth() {
    return new Promise((resolve) => {
        if (document.documentElement.dataset.session === 'ready') {
            resolve();
            return;
        }

        const observer = new MutationObserver(() => {
            if (document.documentElement.dataset.session === 'ready') {
                observer.disconnect();
                resolve();
            }
        });

        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-session']
        });

        // Safety net: never let a stalled session check block hydration.
        setTimeout(() => {
            observer.disconnect();
            resolve();
        }, 5000);
    });
}

async function bootProfileForm() {
    const profileForm = document.getElementById('settings-form');

    if (!profileForm) {
        return;
    }

    await waitForSessionAuth();

    if (document.documentElement.dataset.auth !== 'user') {
        return;
    }

    // planify.js already loads the authenticated profile and applies the
    // university locks above — skip the duplicate GET request.
    if (window.__planifyProfileManaged) {
        return;
    }

    await hydrateProfileForm();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootProfileForm, { once: true });
} else {
    bootProfileForm();
}
