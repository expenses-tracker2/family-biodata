const SUPABASE_URL = "https://thyazdxqupwqbklxfmda.supabase.co";
const SUPABASE_KEY = "sb_publishable_pJ0HgRRb7_wLLLDrkBt26Q_rLE6AUq6";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

// Communicate with the Family Members Edge Function
async function callFamilyMembers(action, extra = {}) {
    const token = sessionStorage.getItem("familyToken");

    if (!token) {
        throw new Error("Please log in first.");
    }

    const { data, error } = await supabaseClient.functions.invoke(
        "family-members",
        {
            body: {
                token,
                action,
                ...extra
            }
        }
    );

    if (error) throw error;

    if (!data.success) {
        throw new Error(data.error || "Request failed.");
    }

    return data;
}

// Upload a profile photo to private Supabase Storage
async function uploadFamilyPhoto(file) {
    if (!file) return null;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
        throw new Error("Please select a JPG, PNG, or WebP image.");
    }

    if (file.size > 5 * 1024 * 1024) {
        throw new Error("Photo must be 5 MB or smaller.");
    }

    const reader = new FileReader();

    const imageData = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read photo."));
        reader.readAsDataURL(file);
    });

    const token = sessionStorage.getItem("familyToken");

    const { data, error } = await supabaseClient.functions.invoke(
        "family-photos",
        {
            body: {
                token,
                action: "upload",
                image: imageData,
                contentType: file.type
            }
        }
    );

    if (error) throw error;

    if (!data?.success || !data.path) {
        throw new Error(data?.error || "Photo upload failed.");
    }

    return data.path;
}

// Get a secure URL for a profile photo
async function getFamilyPhotoUrl(path) {
    if (!path) return null;

    const token = sessionStorage.getItem("familyToken");

    const { data, error } = await supabaseClient.functions.invoke(
        "family-photos",
        {
            body: {
                token,
                action: "get-url",
                path
            }
        }
    );

    if (error) throw error;

    if (!data?.success || !data.signedUrl) {
        throw new Error("Could not retrieve profile photo.");
    }

    return data.signedUrl;
}

async function deleteUnusedFamilyPhoto(path) {
    if (!path) return;

    const token = sessionStorage.getItem("familyToken");

    const { data, error } = await supabaseClient.functions.invoke(
        "family-photos",
        {
            body: {
                token,
                action: "delete-unused",
                path
            }
        }
    );

    if (error || !data?.success) {
        console.error("Photo cleanup failed:", error || data?.error);
    }
}

let editingMemberId = null;
let editingMemberPhotoPath = null;

// Open our family database
let db;

const request = indexedDB.open("FamilyBiodataDB", 1);

request.onupgradeneeded = function (event) {
    db = event.target.result;

    // Create storage for family members
    if (!db.objectStoreNames.contains("members")) {
        db.createObjectStore("members", {
            keyPath: "id",
            autoIncrement: true
        });
    }
};

request.onsuccess = function (event) {
    db = event.target.result;
    console.log("Family database connected successfully!");
    loadMembers();
};

request.onerror = function () {
    alert("Database could not be opened!");
};

const addBtn = document.getElementById("addBtn");
const profileForm = document.getElementById("profileForm");
const cancelBtn = document.getElementById("cancelBtn");
const biodataForm = document.getElementById("biodataForm");

// Open form
addBtn.addEventListener("click", function () {
    editingMemberId = null;
    biodataForm.reset();
    profileForm.style.display = "block";
    profileForm.scrollIntoView({ behavior: "smooth" });
});

// Close form
cancelBtn.addEventListener("click", function () {
    profileForm.style.display = "none";
    loadMembers();
});

// Save Profile to Supabase
biodataForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (sessionStorage.getItem("familyRole") !== "owner") {
        alert("Only the owner can save profiles.");
        return;
    }

    const photoFile = document.getElementById("photo").files[0];

    let photoPath = editingMemberPhotoPath || null;

    if (photoFile) {
        photoPath = await uploadFamilyPhoto(photoFile);
    }

    const member = {

        photo_url: photoPath,
        full_name: document.getElementById("fullName").value.trim(),
        dob: document.getElementById("dob").value || null,
        address: document.getElementById("address").value,
        profession: document.getElementById("profession").value,
        education: document.getElementById("education").value,
        mobile: document.getElementById("mobile").value,
        alternate_mobile: document.getElementById("alternate").value
    };

    const isEditing = editingMemberId !== null;

    if (isEditing) {
        member.id = editingMemberId;
    }

    const submitBtn = biodataForm.querySelector('[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
        await callFamilyMembers(
            isEditing ? "update" : "add",
            { member }
        );

    
    // Delete old photo if a new photo replaced it
    if (
        isEditing &&
        editingMemberPhotoPath &&
        member.photo_url !== editingMemberPhotoPath
    ) {
        await deleteUnusedFamilyPhoto(editingMemberPhotoPath);
    }


        alert(isEditing
            ? "Profile updated successfully!"
            : "Profile saved successfully!"
        );

        editingMemberId = null;
        editingMemberPhotoPath = null;

        biodataForm.reset();
        profileForm.style.display = "none";

        await loadMembers();

    } catch (error) {
        console.error("Profile save failed:", error);
        alert("Unable to save profile. Please try again.");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
});


let photoURLs = [];

function calculateAge(dob) {
    if (!dob) return "Not provided";

    const birthDate = new Date(dob + "T00:00:00");
    const today = new Date();

    let age = today.getFullYear() - birthDate.getFullYear();

    const birthdayNotReached =
        today.getMonth() < birthDate.getMonth() ||
        (today.getMonth() === birthDate.getMonth() &&
         today.getDate() < birthDate.getDate());

    if (birthdayNotReached) age--;

    return age + " years";
}

async function loadMembers() {
    const profileList = document.getElementById("profileList");
    const searchInput = document.getElementById("searchInput");
    const searchTerm = searchInput.value.toLowerCase().trim();

    profileList.innerHTML = "<h2>Family Members</h2><p>Loading profiles...</p>";

    try {
        const result = await callFamilyMembers("list");

        const members = await Promise.all(result.members.map(async member => ({
            id: member.id,
            name: member.full_name,
            dob: member.dob,
            address: member.address,
            profession: member.profession,
            education: member.education,
            mobile: member.mobile,
            alternate: member.alternate_mobile,
            photo: member.photo_url
              ? await 
            getFamilyPhotoUrl(member.photo_url)
              : null
        })));

        profileList.innerHTML = "<h2>Family Members</h2>";

        const filteredMembers = members.filter(member =>
            (member.name || "").toLowerCase().includes(searchTerm) ||
            (member.mobile || "").toLowerCase().includes(searchTerm) ||
            (member.alternate || "").toLowerCase().includes(searchTerm) ||
            (member.address || "").toLowerCase().includes(searchTerm) ||
            (member.profession || "").toLowerCase().includes(searchTerm)
        );

        if (filteredMembers.length === 0) {
            profileList.innerHTML += "<p>No profiles found.</p>";
            return;
        }

        filteredMembers.forEach(member => {
            const card = document.createElement("div");
            card.className = "profile-card";

            const profileTop = document.createElement("div");
            profileTop.className = "profile-top";

            if (member.photo) {
            const photo = document.createElement("img");
            photo.className = "profile-photo";
            photo.src = member.photo;
            photo.alt = member.name + "'s photo";
            profileTop.appendChild(photo);
        } else {
            const placeholder = document.createElement("div");
            placeholder.className = "profile-photo-placeholder";
            placeholder.textContent = member.name
                ? member.name.charAt(0).toUpperCase()
                : "?";

            profileTop.appendChild(placeholder);
        }

            const info = document.createElement("div");
            info.className = "profile-info";

            const name = document.createElement("h3");
            name.textContent = member.name;

            const age = document.createElement("p");
            age.textContent = "Age: " + calculateAge(member.dob);

            const profession = document.createElement("p");
            profession.textContent =
                member.profession || "Profession not provided";

            info.appendChild(name);
            info.appendChild(age);
            info.appendChild(profession);

            profileTop.appendChild(info);
            card.appendChild(profileTop);

            const details = document.createElement("div");
            details.className = "full-details";
            details.hidden = true;


            if (member.photo) {
            const fullPhoto = document.createElement("img");
            fullPhoto.src = member.photo;
            fullPhoto.alt = member.name + "'s photo";
            fullPhoto.className = "full-profile-photo";

            details.appendChild(fullPhoto);
        }
            const fields = [
                ["Date of Birth", member.dob ? member.dob.split("-").reverse().join("/") : ""],
                ["Address", member.address],
                ["Profession", member.profession],
                ["Education", member.education],
                ["Mobile Number", member.mobile],
                ["Alternate Number", member.alternate]
            ];

            fields.forEach(([label, value]) => {
            const row = document.createElement("div");
            row.className = "detail-row";

        if (
            label === "Date of Birth" ||
            label === "Address" ||
            label === "Profession" ||
            label === "Education"
        ) {
            row.classList.add("detail-row-wide");
        }

            const strong = document.createElement("strong");
            strong.textContent = label;

            const span = document.createElement("span");

            if (label === "Education" && value) {
                value.split("\n").filter(item => item.trim()).forEach(item => {
                    const line = document.createElement("div");
                    line.className = "education-item";
                    line.textContent = item.trim();
                    span.appendChild(line);
                });
            } else {
                span.textContent = value || "Not provided";
            }

            if (label === "Date of Birth" || label === "Address" || label === "Profession" || label === "Education") {
                span.style.whiteSpace = "pre-line";
            }

            row.appendChild(strong);
            row.appendChild(span);
            details.appendChild(row);
        });

            const actions = document.createElement("div");
            actions.className = "profile-actions";

            const viewBtn = document.createElement("button");
            viewBtn.textContent = "View Full Profile";

            viewBtn.addEventListener("click", function () {
                details.hidden = !details.hidden;
                viewBtn.textContent = details.hidden
                    ? "View Full Profile"
                    : "Hide Details";
            });

            actions.appendChild(viewBtn);

            if (sessionStorage.getItem("familyRole") === "owner") {
                const editBtn = document.createElement("button");
                editBtn.textContent = "Edit";
                editBtn.addEventListener("click", function () {
                    editMember(member.id);
                });

                const deleteBtn = document.createElement("button");
                deleteBtn.textContent = "Delete";
                deleteBtn.style.background = "#d9534f";

                deleteBtn.addEventListener("click", function () {
                    if (confirm("Are you sure you want to delete " + member.name + "?")) {
                        deleteMember(member.id);
                    }
                });

                actions.appendChild(editBtn);
                actions.appendChild(deleteBtn);
            }

            card.appendChild(actions);
            card.appendChild(details);
            profileList.appendChild(card);
        });

    } catch (error) {
        console.error("Profile loading failed:", error);
        profileList.innerHTML =
            "<h2>Family Members</h2><p>Unable to load profiles. Please try again.</p>";
    }
}

async function editMember(id) {
    try {
        const result = await callFamilyMembers("list");

        const member = result.members.find(
            item => String(item.id) === String(id)
        );

        editingMemberPhotoPath = member?.photo_url || null;

        if (!member) {
            alert("Profile not found.");
            return;
        }

        editingMemberId = member.id;

        document.getElementById("fullName").value = member.full_name || "";
        document.getElementById("dob").value = member.dob || "";
        document.getElementById("address").value = member.address || "";
        document.getElementById("profession").value = member.profession || "";
        document.getElementById("education").value = member.education || "";
        document.getElementById("mobile").value = member.mobile || "";
        document.getElementById("alternate").value = member.alternate_mobile || "";

        document.getElementById("photo").value = "";

        profileForm.style.display = "block";
        profileForm.scrollIntoView({ behavior: "smooth" });

    } catch (error) {
        console.error("Unable to open profile:", error);
        alert("Unable to open profile for editing.");
    }
}

async function deleteMember(id) {
    if (sessionStorage.getItem("familyRole") !== "owner") {
        alert("Only the owner can delete profiles.");
        return;
    }

    try {
        // Get the profile's photo path
        const result = await callFamilyMembers("list");

        const member = result.members.find(
            item => String(item.id) === String(id)
        );

        const photoPath = member?.photo_url || null;

        // Delete the profile from database
        await callFamilyMembers("delete", { id });

        // Delete its photo if no other profile uses it
        if (photoPath) {
            await deleteUnusedFamilyPhoto(photoPath);
        }

        alert("Profile deleted successfully!");

        await loadMembers();

    } catch (error) {
        console.error("Profile deletion failed:", error);
        alert("Unable to delete profile. Please try again.");
    }
}

const searchInput = document.getElementById("searchInput");

searchInput.addEventListener("input", function () {
    loadMembers();
});


// Download complete family backup from Supabase
document.getElementById("backupBtn").addEventListener("click", async function () {

    if (sessionStorage.getItem("familyRole") !== "owner") {
        alert("Only the owner can download a backup.");
        return;
    }

    try {
        const result = await callFamilyMembers("list");

        const members = await Promise.all(
            result.members.map(async member => {

                let photo = null;

                if (member.photo_url) {
                    const signedUrl = await getFamilyPhotoUrl(member.photo_url);

                    const response = await fetch(signedUrl);

                    if (!response.ok) {
                        throw new Error("Could not download a profile photo.");
                    }

                    const photoBlob = await response.blob();

                    photo = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result);
                        reader.onerror = reject;
                        reader.readAsDataURL(photoBlob);
                    });
                }

                return {
                    full_name: member.full_name,
                    dob: member.dob,
                    address: member.address,
                    profession: member.profession,
                    education: member.education,
                    mobile: member.mobile,
                    alternate_mobile: member.alternate_mobile,
                    photo
                };
            })
        );

        const backupData = {
            version: 1,
            createdAt: new Date().toISOString(),
            members
        };

        const blob = new Blob(
            [JSON.stringify(backupData, null, 2)],
            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = "Family-Biodata-Backup.json";
        link.click();

        setTimeout(() => URL.revokeObjectURL(url), 1000);

        alert("Family backup downloaded successfully!");

    } catch (error) {
        console.error("Backup error:", error);
        alert("Backup failed: " + error.message);
    }
});

// Bottom navigation functionality

const homeNav = document.getElementById("homeNav");
const addNav = document.getElementById("addNav");
const settingsNav = document.getElementById("settingsNav");

function setActiveNav(activeButton) {
    document.querySelectorAll(".bottom-nav button").forEach(button => {
        button.classList.remove("active");
    });

    activeButton.classList.add("active");
}

// Show controls according to user role
function updateRoleUI() {
    const isOwner = sessionStorage.getItem("familyRole") === "owner";

    addNav.style.display = isOwner ? "" : "none";
    addBtn.style.display = isOwner ? "" : "none";
}

// Secure Logout
const logoutBtn = document.getElementById("logoutBtn");

logoutBtn.addEventListener("click", async function () {
    const token = sessionStorage.getItem("familyToken");

    try {
        const { data, error } =
            await supabaseClient.functions.invoke(
                "family-verify",
                {
                    body: {
                        token,
                        action: "logout"
                    }
                }
            );

        if (error || !data?.success) {
            throw error || new Error("Logout failed");
        }

        sessionStorage.removeItem("familyToken");
        sessionStorage.removeItem("familyRole");

        location.reload();

    } catch (error) {
        console.error("Secure logout failed:", error);
        alert("Logout failed. Please try again.");
    }
});

// Family button
homeNav.addEventListener("click", function () {
    setActiveNav(homeNav);

    birthdayPage.hidden = true;
    birthdayPage.style.display = "none";

    document.querySelector("main").style.display = "block";
    document.getElementById("settingsPage").style.display = "none";

    profileForm.style.display = "none";

    window.scrollTo({ top: 0, behavior: "smooth" });
});

// Add Profile button
addNav.addEventListener("click", function () {
    if (sessionStorage.getItem("familyRole") !== "owner") return;

    setActiveNav(addNav);

    birthdayPage.hidden = true;
    birthdayPage.style.display = "none";

    document.querySelector("main").style.display = "block";
    document.getElementById("settingsPage").style.display = "none";

    editingMemberId = null;
    biodataForm.reset();

    profileForm.style.display = "block";
    profileForm.scrollIntoView({ behavior: "smooth" });
});

// Settings button
settingsNav.addEventListener("click", function () {
    setActiveNav(settingsNav);

    birthdayPage.hidden = true;
    birthdayPage.style.display = "none";

    document.querySelector("main").style.display = "none";
    document.getElementById("settingsPage").style.display = "block";

    window.scrollTo({ top: 0, behavior: "smooth" });
});


// Settings backup button
document.getElementById("settingsBackupBtn").addEventListener("click", function () {
    document.getElementById("backupBtn").click();
});

// Check Existing Login Session
async function checkFamilySession() {
    const token = sessionStorage.getItem("familyToken");

    if (!token) return;

    try {
        const { data, error } = await supabaseClient.functions.invoke(
            "family-verify",
            {
                body: { token }
            }
        );

        if (error || !data.valid) {
            sessionStorage.removeItem("familyToken");
            sessionStorage.removeItem("familyRole");
            return;
        }

        document.getElementById("loginScreen").style.display = "none";
        updateRoleUI();
        loadMembers();

    } catch (error) {
        console.error("Session verification failed:", error);
    }
}

checkFamilySession();


// Family Login
document.getElementById("loginBtn").addEventListener("click", async () => {
    const code = document.getElementById("accessCode").value.trim();
    const message = document.getElementById("loginMessage");
    const button = document.getElementById("loginBtn");

    if (!/^\d{4}$/.test(code)) {
        message.textContent = "Please enter your 4-digit code.";
        return;
    }

    button.disabled = true;
    message.textContent = "Checking code...";

    try {
        const { data, error } = await supabaseClient.functions.invoke(
            "family-login",
            {
                body: { code }
            }
        );

        if (error) throw error;

        if (data.success) {
            // Verify the newly created session
            const verification = await supabaseClient.functions.invoke(
                "family-verify",
                {
                    body: { token: data.token }
                }
            );

            if (
                verification.error ||
                !verification.data?.valid ||
                verification.data.role !== data.role
            ) {
                throw new Error("Session verification failed");
            }

            sessionStorage.setItem("familyToken", data.token);
            sessionStorage.setItem("familyRole", data.role);

            document.getElementById("loginScreen").style.display = "none";
            updateRoleUI();
            loadMembers();
            message.textContent = "";
        } else {
            message.textContent = data.error || "Login failed.";
        }

    } catch (error) {
        console.error(error);
        message.textContent = "Unable to connect. Please try again.";
    }

    button.disabled = false;
});

console.log("Supabase connected:", !!supabaseClient);

// Restore backup file selection
const restoreBtn = document.getElementById("restoreBtn");
const restoreFileInput = document.getElementById("restoreFileInput");

restoreBtn.addEventListener("click", function () {
    if (sessionStorage.getItem("familyRole") !== "owner") {
        alert("Only the owner can restore a backup.");
        return;
    }

    restoreFileInput.click();
});

// Restore family backup
restoreFileInput.addEventListener("change", async function () {
    const file = restoreFileInput.files[0];

    if (!file) return;

    if (sessionStorage.getItem("familyRole") !== "owner") {
        alert("Only the owner can restore a backup.");
        return;
    }

    try {
        const backupData = JSON.parse(await file.text());

        if (
            backupData.version !== 1 ||
            !Array.isArray(backupData.members)
        ) {
            throw new Error("Invalid backup file.");
        }

        const valid = backupData.members.every(member =>
            member &&
            typeof member.full_name === "string" &&
            member.full_name.trim() !== "" &&
            (member.photo === null ||
                (typeof member.photo === "string" &&
                 member.photo.startsWith("data:image/")))
        );

        if (!valid) {
            throw new Error("Backup contains invalid profile data.");
        }

        const confirmed = confirm(
            "Restore " + backupData.members.length +
            " profiles?\n\nWARNING: All existing profiles will be replaced."
        );

        if (!confirmed) return;

        // Get existing profiles before restoring
const existingResult = await callFamilyMembers("list");
const oldMembers = existingResult.members;

// Upload backup photos and prepare profiles
const preparedMembers = [];

for (const member of backupData.members) {
    let photoPath = null;

    if (member.photo) {
        const photoBlob = await (await fetch(member.photo)).blob();

        if (
            !["image/jpeg", "image/png", "image/webp"].includes(photoBlob.type) ||
            photoBlob.size > 5 * 1024 * 1024
        ) {
            throw new Error("Invalid photo or photo exceeds 5 MB.");
        }

        const photoFile = new File(
            [photoBlob],
            "restore-photo",
            { type: photoBlob.type }
        );

        photoPath = await uploadFamilyPhoto(photoFile);
    }

    preparedMembers.push({
        full_name: member.full_name,
        dob: member.dob || null,
        address: member.address || null,
        profession: member.profession || null,
        education: member.education || null,
        mobile: member.mobile || null,
        alternate_mobile: member.alternate_mobile || null,
        photo_url: photoPath
    });
}

// Restore all profiles atomically
const restoreResult = await callFamilyMembers("restore", {
    members: preparedMembers
});

// Refresh family directory
await loadMembers();

alert(
    "Family backup restored successfully!\nProfiles restored: " +
    restoreResult.restored
);

    } catch (error) {
        alert("Restore failed: " + error.message);
    }

    restoreFileInput.value = "";
});

// Birthday Calendar
const birthdayNav = document.getElementById("birthdayNav");
const birthdayPage = document.getElementById("birthdayPage");
const birthdayTitle = document.getElementById("birthdayCalendarTitle");
const birthdayGrid = document.getElementById("birthdayCalendarGrid");

const thisMonthCount = document.getElementById("thisMonthCount");
const thisMonthBirthdays = document.getElementById("thisMonthBirthdays");
const nextMonthBirthdays = document.getElementById("nextMonthBirthdays");


const birthdayPopup = document.getElementById("birthdayPopup");
const birthdayPopupContent = document.getElementById("birthdayPopupContent");
const closeBirthdayPopup = document.getElementById("closeBirthdayPopup");

let birthdayMonth = new Date();
let birthdayMembers = [];

function getNextBirthday(dob) {
    if (!dob) return null;

    const parts = dob.split("-").map(Number);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let next = new Date(today.getFullYear(), parts[1] - 1, parts[2]);

    if (next < today) {
        next = new Date(today.getFullYear() + 1, parts[1] - 1, parts[2]);
    }

    return next;
}

function getBirthdayParts(dob) {
    if (!dob) return null;
    const parts = dob.split("-").map(Number);
    return { year: parts[0], month: parts[1] - 1, day: parts[2] };
}

function createBirthdayCard(member, year) {
    const parts = getBirthdayParts(member.dob);
    if (!parts) return null;

    const card = document.createElement("div");
    card.className = "upcoming-birthday";

    if (member.photo) {
        const img = document.createElement("img");
        img.src = member.photo;
        img.alt = member.name;
        card.appendChild(img);
    }

    const info = document.createElement("div");
    info.className = "birthday-card-info";

    const name = document.createElement("strong");
    name.textContent = member.name;

    const date = document.createElement("p");
    date.textContent = new Date(year, parts.month, parts.day)
        .toLocaleDateString("en-IN", {
            day: "numeric",
            month: "long"
        });

    const age = document.createElement("small");
    age.textContent = "Turning " + (year - parts.year);

    info.append(name, date, age);
    card.appendChild(info);

    return card;
}

function showBirthdayPopup(member) {
    const parts = getBirthdayParts(member.dob);
    if (!parts) return;

    const today = new Date();
    const birthdayThisYear = new Date(
        today.getFullYear(), parts.month, parts.day
    );

    const turningAge = today.getFullYear() - parts.year +
        (birthdayThisYear < new Date(
            today.getFullYear(), today.getMonth(), today.getDate()
        ) ? 1 : 0);

    birthdayPopupContent.innerHTML = "";

    if (member.photo) {
        const img = document.createElement("img");
        img.src = member.photo;
        img.className = "birthday-popup-photo";
        img.alt = member.name;
        birthdayPopupContent.appendChild(img);
    }

    const name = document.createElement("h2");
    name.textContent = member.name;

    const dob = document.createElement("p");
    dob.textContent = "Born: " + new Date(
        parts.year, parts.month, parts.day
    ).toLocaleDateString("en-IN", {
        day: "numeric", month: "long", year: "numeric"
    });

    const age = document.createElement("h3");
    age.textContent = "🎂 Turning " + turningAge;

    birthdayPopupContent.append(name, dob, age);
    birthdayPopup.hidden = false;
}

async function renderBirthdayCalendar() {
    birthdayTitle.textContent = birthdayMonth.toLocaleDateString(
        "en-IN", { month: "long", year: "numeric" }
    );

    birthdayGrid.innerHTML = "";
    thisMonthBirthdays.innerHTML = "";
    nextMonthBirthdays.innerHTML = "";
    

    try {
        const result = await callFamilyMembers("list");

        birthdayMembers = await Promise.all(
            result.members.map(async member => ({
                name: member.full_name,
                dob: member.dob,
                photo: member.photo_url
                    ? await getFamilyPhotoUrl(member.photo_url)
                    : null
            }))
        );

        const year = birthdayMonth.getFullYear();
        const month = birthdayMonth.getMonth();

        const birthdaysInMonth = (y, m) =>
            birthdayMembers.filter(member => {
                const parts = getBirthdayParts(member.dob);
                return parts && parts.month === m;
            }).sort((a, b) =>
                getBirthdayParts(a.dob).day -
                getBirthdayParts(b.dob).day
            );

        // Calendar headings
        ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            .forEach(day => {
                const heading = document.createElement("div");
                heading.className = "birthday-day";
                heading.textContent = day;
                heading.style.fontWeight = "700";
                birthdayGrid.appendChild(heading);
            });

        const firstDay = new Date(year, month, 1).getDay();
        const totalDays = new Date(year, month + 1, 0).getDate();

        for (let i = 0; i < firstDay; i++) {
            birthdayGrid.appendChild(document.createElement("div"));
        }

        const today = new Date();

        for (let day = 1; day <= totalDays; day++) {
            const cell = document.createElement("div");
            cell.className = "birthday-day";
            cell.textContent = day;

            const matches = birthdayMembers.filter(member => {
                const parts = getBirthdayParts(member.dob);
                return parts && parts.month === month &&
                    parts.day === day;
            });

            if (matches.length) {
                cell.classList.add("has-birthday");
                cell.title = matches.map(m => m.name).join(", ");

                cell.addEventListener("click", () => {
                    if (matches.length === 1) {
                        showBirthdayPopup(matches[0]);
                    } else {
                        birthdayPopupContent.innerHTML = "";
                        matches.forEach(member => {
                            const button = document.createElement("button");
                            button.className = "birthday-member-choice";
                            button.textContent = member.name;
                            button.addEventListener("click", () =>
                                showBirthdayPopup(member)
                            );
                            birthdayPopupContent.appendChild(button);
                        });
                        birthdayPopup.hidden = false;
                    }
                });
            }

            if (
                today.getFullYear() === year &&
                today.getMonth() === month &&
                today.getDate() === day
            ) {
                cell.classList.add("today");
            }

            birthdayGrid.appendChild(cell);
        }

        // This month's birthdays
        const currentBirthdays = birthdaysInMonth(year, month);
        thisMonthCount.textContent =
            currentBirthdays.length + " Birthdays";

        currentBirthdays.forEach(member => {
            const card = createBirthdayCard(member, year);
            if (card) thisMonthBirthdays.appendChild(card);
        });

        if (!currentBirthdays.length) {
            thisMonthBirthdays.textContent = "No birthdays this month.";
        }

        // Next month's birthdays
        const nextDate = new Date(year, month + 1, 1);
        const nextBirthdays = birthdaysInMonth(
            nextDate.getFullYear(), nextDate.getMonth()
        );

        nextBirthdays.forEach(member => {
            const card = createBirthdayCard(member, nextDate.getFullYear());
            if (card) nextMonthBirthdays.appendChild(card);
        });

        if (!nextBirthdays.length) {
            nextMonthBirthdays.textContent = "No birthdays next month.";
        }

        // All upcoming birthdays in the next 30 days
        const start = new Date();
        start.setHours(0, 0, 0, 0);

 

    } catch (error) {
        console.error("Birthday calendar error:", error);
        
     } 
    }

// Close birthday popup
closeBirthdayPopup.addEventListener("click", function () {
    birthdayPopup.hidden = true;
});

birthdayPopup.addEventListener("click", function (event) {
    if (event.target === birthdayPopup) {
        birthdayPopup.hidden = true;
    }
});

// Open Birthday page
birthdayNav.addEventListener("click", function () {
    setActiveNav(birthdayNav);

    document.querySelector("main").style.display = "none";
    document.getElementById("settingsPage").style.display = "none";

    birthdayPage.hidden = false;
    birthdayPage.style.display = "block";

    window.scrollTo({ top: 0, behavior: "smooth" });
    renderBirthdayCalendar();
});

// Previous month
document.getElementById("birthdayPrevMonth")
    .addEventListener("click", function () {
        birthdayMonth.setMonth(birthdayMonth.getMonth() - 1);
        renderBirthdayCalendar();
    });

// Next month
document.getElementById("birthdayNextMonth")
    .addEventListener("click", function () {
        birthdayMonth.setMonth(birthdayMonth.getMonth() + 1);
        renderBirthdayCalendar();
    });
