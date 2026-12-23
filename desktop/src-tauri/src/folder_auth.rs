// Windows checks the current user's consent. No credentials or biometric data
// are received or stored by Notepad; only a verified result opens a folder.
#[cfg(windows)]
mod hello {
    use std::{ffi::c_void,sync::atomic::{AtomicBool,Ordering},thread,time::{Duration,Instant}};
    use windows::{
        core::HSTRING,
        Security::Credentials::UI::{UserConsentVerifier,UserConsentVerifierAvailability as Availability,UserConsentVerificationResult as Verification},
        Win32::{Foundation::HWND,System::WinRT::{RoGetActivationFactory,RoInitialize,RoUninitialize,RO_INIT_MULTITHREADED,IUserConsentVerifierInterop},UI::WindowsAndMessaging::GetForegroundWindow},
    };
    use windows_future::IAsyncOperation;

    static ACTIVE:AtomicBool=AtomicBool::new(false);
    struct Guard;
    impl Drop for Guard {fn drop(&mut self){ACTIVE.store(false,Ordering::Release);}}
    struct Apartment;
    impl Drop for Apartment {fn drop(&mut self){unsafe{RoUninitialize();}}}

    fn message(purpose:&str)->Result<&'static str,String>{
        match purpose{
            "open"=>Ok("Verify your identity to access a protected Notepad folder."),
            "note-open"=>Ok("Verify your identity to access an encrypted Notepad note."),
            "note-lock"=>Ok("Verify your identity to protect this Notepad note."),
            "lock"=>Ok("Verify your identity to protect this Notepad folder."),
            "remove"=>Ok("Verify your identity to remove folder protection."),
            "export"=>Ok("Verify your identity to export protected folders."),
            _=>Err("Invalid folder authentication request.".into())
        }
    }

    fn availability_status(value:Availability)->&'static str{
        if value==Availability::Available{"available"}
        else if value==Availability::DeviceBusy{"busy"}
        else{"unavailable"}
    }
    fn verification_status(value:Verification)->&'static str{
        if value==Verification::Verified{"verified"}
        else if value==Verification::Canceled{"canceled"}
        else if value==Verification::DeviceBusy{"busy"}
        else if value==Verification::DeviceNotPresent||value==Verification::NotConfiguredForUser||value==Verification::DisabledByPolicy{"unavailable"}
        else{"denied"}
    }
    // WebView2's document focus is not the owning native window's activation.
    // Windows Hello may complete before Windows restores foreground activation.
    fn wait_for_foreground(handle:HWND)->bool{
        let deadline=Instant::now()+Duration::from_secs(4);
        loop{
            if unsafe{GetForegroundWindow()}==handle{return true}
            if Instant::now()>=deadline{return false}
            thread::sleep(Duration::from_millis(50));
        }
    }
    pub fn verify(handle:isize,purpose:&str)->Result<&'static str,String>{
        let prompt=message(purpose)?;
        if handle==0{return Err("Notepad window is unavailable.".into())}
        if ACTIVE.swap(true,Ordering::AcqRel){return Ok("busy")}
        let _guard=Guard;
        unsafe{RoInitialize(RO_INIT_MULTITHREADED)}.map_err(|_|"Could not initialize Windows authentication.")?;
        let _apartment=Apartment;
        let available=UserConsentVerifier::CheckAvailabilityAsync()
            .and_then(|operation|operation.join()).map_err(|_|"Could not check Windows Hello.")?;
        let status=availability_status(available);
        if status!="available"{return Ok(status)}
        // Desktop interop needs a real parent HWND. It is supported on Windows 11.
        let verifier:IUserConsentVerifierInterop=match unsafe{RoGetActivationFactory(&HSTRING::from("Windows.Security.Credentials.UI.UserConsentVerifier"))}{
            Ok(value)=>value,Err(_)=>return Ok("unavailable")
        };
        let operation:IAsyncOperation<Verification>=unsafe{
            verifier.RequestVerificationForWindowAsync(HWND(handle as *mut c_void),&HSTRING::from(prompt))
        }.map_err(|_|"Could not open Windows Hello.")?;
        let result=operation.join().map_err(|_|"Windows authentication failed.")?;
        let result=verification_status(result);
        if result=="verified"&&!wait_for_foreground(HWND(handle as *mut c_void)){return Ok("inactive")}
        Ok(result)
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]fn only_verified_grants_access(){
            assert_eq!(verification_status(Verification::Verified),"verified");
            for result in [Verification::Canceled,Verification::RetriesExhausted,Verification::DeviceBusy,Verification::NotConfiguredForUser,Verification::DeviceNotPresent,Verification::DisabledByPolicy]{
                assert_ne!(verification_status(result),"verified");
            }
            assert!(message("delete filesystem").is_err());
            assert_eq!(availability_status(Availability::NotConfiguredForUser),"unavailable");
        }
    }
}
#[cfg(windows)]
pub use hello::verify;
