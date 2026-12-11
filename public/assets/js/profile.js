console.log("🔥 PROFILE.JS IS RUNNING!");

document.addEventListener('DOMContentLoaded', async () => {
    const profileForm = document.getElementById('settings-form');
    let initialValues = [];

    if (!profileForm) {
        console.error('Profile form not found!');
        return;
    }

    // Profile fields
    const roleField = document.getElementById('profile-role');
    const timezoneField = document.getElementById('profile-timezone');
    const bioField = document.getElementById('profile-bio');

    // Load profile information
    try {
        const response = await fetch('../controllers/UserController.php');
        const data = await response.json();

        console.log('Profile API response:', data);

        if (!response.ok || !data.success) {
            console.error('Profile loading failed:', data.message);
            alert(data.message || 'Unable to load your profile.');
            return;
        }

        const user = data.user;

        const isUniversityAccount =
            user.registration_type === 'university';

        // Lock university email
        const emailField = profileForm.elements.namedItem('email');

        if (emailField) {
            emailField.readOnly = isUniversityAccount;
        }

        // Handle university field according to account type
        const universityField =
            profileForm.elements.namedItem('university');

        if (universityField) {
            const universityLabel = universityField.closest('label');

            if (isUniversityAccount) {
                if (universityLabel) {
                    universityLabel.hidden = false;
                }

                const savedUniversity = user.university;

                if (savedUniversity) {
                    const universityExists = Array.from(
                        universityField.options
                    ).some(option => option.value === savedUniversity);

                    if (!universityExists) {
                        const option = document.createElement('option');
                        option.value = savedUniversity;
                        option.textContent = savedUniversity;
                        universityField.appendChild(option);
                    }

                    universityField.value = savedUniversity;
                }

                universityField.disabled = true;

            } else {
                if (universityLabel) {
                    universityLabel.hidden = true;
                }

                universityField.disabled = false;
            }
        }

        // Populate basic profile fields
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

        // Populate role (read-only)
        if (roleField) {
            const allowedRoles = ['student', 'provider', 'both'];

            roleField.value = allowedRoles.includes(user.role)
                ? user.role
                : 'student';
        }

        // Populate timezone
        if (timezoneField) {
            const savedTimezone = user.timezone || 'UTC';

            // Add saved timezone if it is not currently an option
            const timezoneExists = Array.from(
                timezoneField.options
            ).some(option => option.value === savedTimezone);

            if (!timezoneExists) {
                const option = document.createElement('option');
                option.value = savedTimezone;
                option.textContent = savedTimezone;
                timezoneField.appendChild(option);
            }

            timezoneField.value = savedTimezone;
        }

        // Populate bio
        if (bioField) {
            bioField.value = user.bio || '';
        }

        console.log('✅ Profile fields populated successfully!');

        // Save the original values AFTER the database data has loaded
        initialValues = Array.from(profileForm.elements).map(field => ({
            field: field,
            value: field.value
        }));

        // Cancel button: restore the last saved values
        document.getElementById('settings-cancel').addEventListener('click', () => {
            initialValues.forEach(item => {
                if (item.field.type !== 'button' && item.field.type !== 'submit') {
                    item.field.value = item.value;
                    item.field.setCustomValidity('');
                }
            });

            alert('Changes discarded.');
        });

        console.log('ROLE FIELD:', roleField?.value);
        console.log('TIMEZONE FIELD:', timezoneField?.value);
        console.log('BIO FIELD:', bioField?.value);

    } catch (error) {
        console.error('Error loading profile:', error);
        alert('A server error occurred while loading your profile.');
        return;
    }

    // Save profile changes
    profileForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const formData = new FormData(profileForm);

        // Ensure optional profile fields are included
        if (timezoneField) {
            formData.set('timezone', timezoneField.value);
        }

        if (bioField) {
            formData.set('bio', bioField.value);
        }

        try {
            const response = await fetch('../controllers/UserController.php', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            console.log('Profile update response:', data);

            if (!response.ok || !data.success) {
                alert(data.message || 'Profile update failed.');
                return;
            }

            // Update the original values after a successful database save
            initialValues = Array.from(profileForm.elements).map(field => ({
                field: field,
                value: field.value
            }));

            alert(data.message);

        } catch (error) {
            console.error('Error updating profile:', error);
            alert('A server error occurred while updating your profile.');
        }
    });
});
